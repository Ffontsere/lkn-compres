// Worker lkn-compres: API + pàgina (assets) + resum dels dimecres.
// Accés: Cloudflare Access davant de tot. El Worker torna a validar el JWT d'Access
// i decideix el rol segons les llistes EDITORS / CONSULTA (variables d'entorn).
import { calcular, files, resumSetmanal, CLAU, CONFIG_DEFECTE } from './logica.js';

const TAULES = ['comandes', 'linies_comanda', 'confirmacions', 'linies_confirmacio', 'albarans', 'linies_albara', 'canvis_data'];
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const err = (m, s = 400) => json({ error: m }, s);
const ara = () => new Date().toISOString();
const avuiMadrid = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    let u;
    try { u = await usuari(req, env, url, ctx); } catch (e) { return err('Accés no vàlid: ' + e.message, 401); }
    if (!u) return err('Cal entrar amb Cloudflare Access', 401);
    const rol = rolDe(u, env);
    if (!rol) return err(`L'usuari ${u} no té accés a aquesta eina`, 403);

    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      return await api(req, env, url, u, rol);
    } catch (e) {
      return err('Error intern: ' + e.message, 500);
    }
  },

  // Dimecres al matí (cron a wrangler.toml)
  async scheduled(ev, env, ctx) {
    ctx.waitUntil(enviarResum(env));
  },
};

async function api(req, env, url, u, rol) {
  const db = env.DB, m = req.method, p = url.pathname;
  const editor = rol === 'editor';
  const cos = async () => { try { return await req.json(); } catch { throw new Error('JSON no vàlid'); } };

  if (m === 'GET' && p === '/api/estat') {
    const [raw, cfg] = await Promise.all([carregar(db), config(db)]);
    return json({ usuari: u, rol, ...calcular(raw, cfg, avuiMadrid()) });
  }

  if (m === 'GET' && p === '/api/resum') {
    const [raw, cfg] = await Promise.all([carregar(db), config(db)]);
    return json(resumSetmanal(calcular(raw, cfg, avuiMadrid())));
  }

  if (!editor) return err('Només lectura: el teu usuari no pot modificar dades', 403);

  // Simular o desar un document llegit al navegador
  if (m === 'POST' && p === '/api/document') {
    const { doc, simular, reemplacar } = await cos();
    validarDoc(doc);
    const [taula, taulaL, fk] = CLAU[doc.tipus];
    const existeix = await db.prepare(`SELECT num FROM ${taula} WHERE num = ?`).bind(doc.num).first();
    if (existeix && !reemplacar) return json({ duplicat: true, num: doc.num }, 409);

    const fl = files(doc, u, ara());
    const [raw, cfg] = await Promise.all([carregar(db), config(db)]);
    // simulació en memòria: treu la versió antiga (si es reemplaça) i hi posa la nova
    raw[taula] = raw[taula].filter(x => x.num !== doc.num);
    const antics = new Set(raw[taulaL].filter(x => x[fk] === doc.num).map(x => x.id));
    raw[taulaL] = raw[taulaL].filter(x => x[fk] !== doc.num);
    if (taula === 'comandes') raw.canvis_data = raw.canvis_data.filter(c => !antics.has(c.linia_comanda_id));
    let tmp = -1;
    raw[taula].push(...fl[taula]);
    raw[taulaL].push(...fl[taulaL].map(x => ({ id: tmp--, ...x })));
    const e = calcular(raw, cfg, avuiMadrid());
    const resultat = resultatDoc(e, doc);
    if (simular) return json({ simulat: true, existeix: !!existeix, ...resultat });

    const st = [];
    if (existeix) st.push(db.prepare(`DELETE FROM ${taula} WHERE num = ?`).bind(doc.num));
    st.push(...ins(db, taula, fl[taula]), ...ins(db, taulaL, fl[taulaL]));
    st.push(log(db, u, existeix ? 'reemplaça' : 'desa', `${doc.tipus} ${doc.num}`));
    await db.batch(st);
    return json({ desat: true, ...resultat });
  }

  // Esborrar un document
  let mm;
  if (m === 'DELETE' && (mm = p.match(/^\/api\/document\/(comanda|confirmacio|albara)\/(.+)$/))) {
    const [taula] = CLAU[mm[1]], num = decodeURIComponent(mm[2]);
    const r = await db.batch([db.prepare(`DELETE FROM ${taula} WHERE num = ?`).bind(num), log(db, u, 'esborra', `${mm[1]} ${num}`)]);
    return json({ esborrat: r[0].meta.changes });
  }

  // Marcar una confirmació amb incidències com a revisada
  if (m === 'POST' && (mm = p.match(/^\/api\/confirmacio\/(.+)\/revisar$/))) {
    const { revisada = true, nota = '' } = await cos();
    const num = decodeURIComponent(mm[1]);
    await db.batch([
      db.prepare('UPDATE confirmacions SET revisada=?, nota=?, revisada_per=?, revisada_el=? WHERE num=?').bind(revisada ? 1 : 0, nota, u, ara(), num),
      log(db, u, 'revisa', `${num}: ${nota}`),
    ]);
    return json({ ok: true });
  }

  // Canvi de data prevista (avís de retard): una o diverses línies
  if (m === 'POST' && p === '/api/retard') {
    const { linies, data_nova, motiu = '' } = await cos();
    if (!Array.isArray(linies) || !linies.length) return err('Cap línia seleccionada');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data_nova || '')) return err('Data no vàlida');
    const [raw, cfg] = await Promise.all([carregar(db), config(db)]);
    const e = calcular(raw, cfg, avuiMadrid());
    const per = new Map(e.linies.map(l => [l.id, l]));
    const st = [];
    for (const id of linies) {
      const l = per.get(+id); if (!l) continue;
      st.push(db.prepare('INSERT INTO canvis_data (linia_comanda_id, data_anterior, data_nova, motiu, usuari, creat_el) VALUES (?,?,?,?,?,?)')
        .bind(l.id, l.data_prevista, data_nova, motiu, u, ara()));
    }
    st.push(log(db, u, 'canvi data', `${st.length} línies → ${data_nova}: ${motiu}`));
    await db.batch(st);
    return json({ ok: true, canviades: st.length - 1 });
  }

  // Entrada al magatzem d'un albarà
  if (m === 'POST' && p === '/api/entrada') {
    const { num_albara, data } = await cos();
    if (data && !/^\d{4}-\d{2}-\d{2}$/.test(data)) return err('Data no vàlida');
    await db.batch([
      db.prepare('UPDATE albarans SET data_entrada=?, entrada_per=? WHERE num=?').bind(data || null, u, num_albara),
      log(db, u, 'entrada', `${num_albara} ${data || '(esborrada)'}`),
    ]);
    return json({ ok: true });
  }

  if (m === 'POST' && p === '/api/config') {
    const c = await cos();
    const st = Object.entries(c).filter(([k]) => k in CONFIG_DEFECTE)
      .map(([k, v]) => db.prepare('INSERT INTO config (clau, valor) VALUES (?,?) ON CONFLICT(clau) DO UPDATE SET valor=excluded.valor').bind(k, String(v)));
    if (!st.length) return err('Cap paràmetre vàlid');
    st.push(log(db, u, 'config', JSON.stringify(c)));
    await db.batch(st);
    return json({ ok: true });
  }

  return err('Ruta desconeguda', 404);
}

// ---------- Dades ----------
async function carregar(db) {
  const rs = await db.batch(TAULES.map(t => db.prepare(`SELECT * FROM ${t}`)));
  return Object.fromEntries(TAULES.map((t, i) => [t, rs[i].results]));
}
async function config(db) {
  const { results } = await db.prepare('SELECT clau, valor FROM config').all();
  return Object.fromEntries(results.map(r => [r.clau, r.valor]));
}
function ins(db, taula, rows) {
  return rows.map(r => {
    const k = Object.keys(r);
    return db.prepare(`INSERT INTO ${taula} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).bind(...k.map(x => r[x] ?? null));
  });
}
const log = (db, u, accio, detall) => db.prepare('INSERT INTO registre (quan, usuari, accio, detall) VALUES (?,?,?,?)').bind(ara(), u, accio, detall);

function validarDoc(doc) {
  if (!doc || !CLAU[doc.tipus]) throw new Error('Document no vàlid');
  if (!doc.num) throw new Error('El document no té número');
  if (!Array.isArray(doc.linies) || !doc.linies.length) throw new Error('El document no té línies');
}

// Què ha passat amb aquest document en concret, per ensenyar-ho abans i després de desar
function resultatDoc(e, doc) {
  if (doc.tipus === 'comanda') {
    const ls = e.linies.filter(l => l.num_comanda === doc.num);
    return { comanda: e.comandes.find(c => c.num === doc.num), linies: ls };
  }
  if (doc.tipus === 'confirmacio') return { confirmacio: e.confirmacions.find(c => c.num === doc.num) };
  return { albara: e.albarans.find(a => a.num === doc.num) };
}

// ---------- Accés ----------
function rolDe(u, env) {
  const ll = s => (s || '').toLowerCase().split(/[,;\s]+/).filter(Boolean);
  if (ll(env.EDITORS).includes(u)) return 'editor';
  if (ll(env.CONSULTA).includes(u)) return 'consulta';
  return null;
}

let certs = null, certsQuan = 0;
async function usuari(req, env, url, ctx) {
  // Només en local (wrangler dev): usuari de proves definit a .dev.vars
  if (env.DEV_USER && ['localhost', '127.0.0.1'].includes(url.hostname)) return env.DEV_USER.toLowerCase();
  // Access activat sobre el Worker (Workers & Pages → lkn-compres → Access): Cloudflare ja ha validat l'usuari
  if (ctx && ctx.access) {
    const id = await ctx.access.getIdentity();
    return (id && id.email || '').toLowerCase() || null;
  }
  // Alternativa: aplicació d'Access per nom de host; es valida el JWT aquí
  const jwt = req.headers.get('Cf-Access-Jwt-Assertion');
  if (!jwt) return null;
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD) throw new Error('Falta configurar ACCESS_TEAM i ACCESS_AUD');
  const [h, p, s] = jwt.split('.');
  const dec = x => JSON.parse(new TextDecoder().decode(b64(x)));
  const head = dec(h), pay = dec(p);
  if (!certs || Date.now() - certsQuan > 3600e3) {
    certs = (await (await fetch(`https://${env.ACCESS_TEAM}/cdn-cgi/access/certs`)).json()).keys;
    certsQuan = Date.now();
  }
  const jwk = certs.find(k => k.kid === head.kid);
  if (!jwk) throw new Error('clau desconeguda');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new Error('signatura incorrecta');
  const aud = Array.isArray(pay.aud) ? pay.aud : [pay.aud];
  if (!aud.includes(env.ACCESS_AUD)) throw new Error('audiència incorrecta');
  if (pay.exp * 1000 < Date.now()) throw new Error('sessió caducada');
  return (pay.email || '').toLowerCase() || null;
}
function b64(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}

// ---------- Resum dels dimecres ----------
async function enviarResum(env) {
  const [raw, cfg] = await Promise.all([carregar(env.DB), config(env.DB)]);
  const r = resumSetmanal(calcular(raw, cfg, avuiMadrid()));
  if (!env.CORREU || !env.CORREU_DE || !env.CORREU_A) { console.log('Resum (correu no configurat):\n' + r.text); return; }
  const { EmailMessage } = await import('cloudflare:email');
  for (const a of env.CORREU_A.split(/[,;\s]+/).filter(Boolean)) {
    const mime = [
      `From: Control compres LKN <${env.CORREU_DE}>`, `To: <${a}>`,
      `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(r.assumpte)))}?=`,
      `Message-ID: <${crypto.randomUUID()}@${env.CORREU_DE.split('@')[1]}>`,
      `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
      btoa(unescape(encodeURIComponent(r.text))).replace(/.{76}/g, '$&\r\n'),
    ].join('\r\n');
    await env.CORREU.send(new EmailMessage(env.CORREU_DE, a, mime));
  }
}
