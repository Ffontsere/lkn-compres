// Lògica de creuament comanda ↔ confirmació ↔ albarà.
// Funció pura: rep les taules en brut i calcula tot l'estat derivat. El Worker la crida a cada
// lectura (el volum és petit) i també per simular un document abans de desar-lo.

export const CONFIG_DEFECTE = {
  inici: '2026-12-01',      // comandes anteriors: es controlen però queden fora dels indicadors
  dies_sense_conf: 7,       // avís si una comanda fa més d'aquests dies sense confirmació
  tolerancia_preu: 0.01,    // € per unitat (Pettinaroli arrodoneix el preu net)
  termini_llarg: 60,        // dies comanda → sortida a partir dels quals s'avisa
  tolerancia_retard: 0,     // dies de marge per considerar un enviament puntual
};

const DIA = 86400000;
export const dies = (a, b) => (a && b) ? Math.round((Date.parse(b) - Date.parse(a)) / DIA) : null;
const r2 = n => Math.round(n * 100) / 100;
const numCom = n => { const m = /^(\d{4})\/(\d+)$/.exec(n || ''); return m ? +m[1] * 1e6 + +m[2] : null; };
const esMagatzem = adr => !adr || /LKN/i.test(adr);

export function calcular(raw, cfg = {}, avui = new Date().toISOString().slice(0, 10)) {
  const C = { ...CONFIG_DEFECTE, ...cfg };
  C.dies_sense_conf = +C.dies_sense_conf; C.tolerancia_preu = +C.tolerancia_preu;
  C.termini_llarg = +C.termini_llarg; C.tolerancia_retard = +C.tolerancia_retard;

  const comandes = new Map();
  for (const c of raw.comandes || []) {
    comandes.set(c.num, { ...c, anterior: !!c.anterior || (c.data && c.data < C.inici), linies: [], confs: new Set() });
  }
  // comanda no carregada i sense data: es dedueix pel número (són correlatius)
  const nums = [...comandes.values()];
  const minNou = Math.min(...nums.filter(c => !c.anterior).map(c => numCom(c.num)).filter(Boolean));
  const maxVell = Math.max(...nums.filter(c => c.anterior).map(c => numCom(c.num)).filter(Boolean));
  const esAnterior = (num, data) => {
    if (data) return data < C.inici;
    const n = numCom(num); if (n == null) return false;
    return (Number.isFinite(minNou) && n < minNou) || (Number.isFinite(maxVell) && n <= maxVell);
  };

  const linies = (raw.linies_comanda || []).slice()
    .sort((a, b) => a.num_comanda.localeCompare(b.num_comanda) || a.ordre - b.ordre)
    .map(l => ({ ...l, conf: [], assignacions: [], enviat: 0, incidencies: [], avisos: [] }));
  const perClau = new Map();
  for (const l of linies) {
    const c = comandes.get(l.num_comanda); if (!c) continue;
    c.linies.push(l);
    l.data_comanda = c.data; l.anterior = c.anterior;
    const k = l.num_comanda + '|' + l.codi_pett;
    if (!perClau.has(k)) perClau.set(k, []);
    perClau.get(k).push(l);
  }

  // ---------- 1. Confirmacions ----------
  const lc = groupBy(raw.linies_confirmacio || [], 'num_conf');
  const confirmacions = (raw.confirmacions || []).slice()
    .sort((a, b) => (a.data || '').localeCompare(b.data || '') || a.num.localeCompare(b.num))
    .map(cf => ({ ...cf, incidencies: [], avisos: [], comandes: [],
      linies: (lc.get(cf.num) || []).sort((a, b) => a.ordre - b.ordre).map(x => ({ ...x, estat: 'ok', notes: [] })) }));

  for (const cf of confirmacions) {
    const nums = new Set();
    for (const cl of cf.linies) {
      nums.add(cl.num_comanda);
      const com = comandes.get(cl.num_comanda);
      if (!com) {
        cl.estat = esAnterior(cl.num_comanda, cl.data_comanda) ? 'anterior' : 'comanda_no_carregada';
        if (cl.estat === 'comanda_no_carregada') cf.avisos.push(`Comanda ${cl.num_comanda} no carregada: no es pot validar ${cl.codi_pett}`);
        continue;
      }
      com.confs.add(cf.num);
      const cands = perClau.get(cl.num_comanda + '|' + cl.codi_pett) || [];
      if (!cands.length) {
        cl.estat = 'incidencia'; cl.notes.push('No és a la comanda');
        cf.incidencies.push(`${cl.codi_pett} (${cl.descripcio}): no és a la comanda ${cl.num_comanda}`);
        continue;
      }
      // preu: sempre es compara amb la línia de la comanda
      const lp = cands[0], dif = cl.preu_net - lp.preu_net;
      if (lp.preu_net != null && cl.preu_net != null && Math.abs(dif) > C.tolerancia_preu + 1e-9) {
        const t = `Preu net ${fmt(cl.preu_net)} € ≠ comanda ${fmt(lp.preu_net)} € (${dif > 0 ? '+' : ''}${fmt(dif)} €/u)`;
        cl.estat = 'incidencia'; cl.notes.push(t); lp.incidencies.push(t);
        cf.incidencies.push(`${lp.codi_pf} ${cl.codi_pett}: ${t}`);
      }
      let rest = cl.quantitat;
      for (const l of cands) {
        const pend = l.quantitat - sum(l.conf, 'q');
        if (pend <= 0) continue;
        const q = Math.min(rest, pend);
        l.conf.push({ num_conf: cf.num, q, data: cl.data_sortida, preu: cl.preu_net });
        rest -= q;
        const lead = dies(com.data, cl.data_sortida);
        if (lead != null && lead > C.termini_llarg) {
          const t = `Termini llarg: ${lead} dies des de la comanda`;
          if (!cl.notes.includes(t)) cl.notes.push(t); l.avisos.push(t);
        }
        if (rest <= 0) break;
      }
      if (rest > 0) {
        const t = `Confirma ${cl.quantitat} u., més del que s'ha demanat (+${rest})`;
        cl.estat = 'incidencia'; cl.notes.push(t); cf.incidencies.push(`${cl.codi_pett}: ${t}`);
      }
    }
    cf.comandes = [...nums];
    // destinació
    for (const n of nums) {
      const com = comandes.get(n); if (!com) continue;
      if (cf.destinacio && esMagatzem(com.adreca))
        cf.incidencies.push(`Enviament directe a «${cf.destinacio}», però la comanda ${n} va al magatzem`);
      if (!cf.destinacio && !esMagatzem(com.adreca))
        cf.incidencies.push(`La comanda ${n} va a «${com.adreca}», però la confirmació no indica destinació (anirà al magatzem)`);
    }
  }
  // línies de comanda no confirmades (o confirmades en part) en comandes que sí tenen confirmació
  for (const com of comandes.values()) {
    if (!com.confs.size) continue;
    for (const l of com.linies) {
      const qc = sum(l.conf, 'q');
      if (qc < l.quantitat) {
        const t = qc ? `Confirmades ${qc} de ${l.quantitat} u.` : 'No apareix a cap confirmació';
        l.incidencies.push(t);
        for (const cf of confirmacions) if (cf.comandes.includes(com.num))
          { cf.incidencies.push(`${l.codi_pf} ${l.codi_pett} (${l.descripcio}): ${t}`); break; }
      }
    }
  }
  for (const cf of confirmacions) {
    cf.estat_calc = cf.incidencies.length ? (cf.revisada ? 'revisada' : 'incidencia') : 'ok';
  }

  // data prevista: la confirmada; si hi ha canvis manuals, l'últim
  const canvis = groupBy((raw.canvis_data || []).slice().sort((a, b) => a.creat_el.localeCompare(b.creat_el)), 'linia_comanda_id');
  for (const l of linies) {
    l.data_conf = l.conf.length ? l.conf.map(c => c.data).filter(Boolean).sort().pop() || null : null;
    l.num_conf = [...new Set(l.conf.map(c => c.num_conf))].join(', ') || null;
    const cv = canvis.get(l.id) || [];
    l.canvis = cv;
    l.data_prevista = cv.length ? cv[cv.length - 1].data_nova : l.data_conf;
  }

  // ---------- 2. Albarans ----------
  const la = groupBy(raw.linies_albara || [], 'num_albara');
  const albarans = (raw.albarans || []).slice()
    .sort((a, b) => (a.data || '').localeCompare(b.data || '') || a.num.localeCompare(b.num))
    .map(a => ({ ...a, avisos: [], linies: (la.get(a.num) || []).sort((x, y) => x.ordre - y.ordre).map(x => ({ ...x, assignacions: [] })) }));
  for (const alb of albarans) {
    for (const al of alb.linies) {
      const com = comandes.get(al.num_comanda);
      if (!com) {
        al.estat = esAnterior(al.num_comanda, al.data_comanda) ? 'anterior' : 'comanda_no_carregada';
        if (al.estat === 'comanda_no_carregada') alb.avisos.push(`${al.codi_pett} ${al.model}: comanda ${al.num_comanda} no carregada`);
        continue;
      }
      const cands = perClau.get(al.num_comanda + '|' + al.codi_pett) || [];
      if (!cands.length) {
        al.estat = 'no_demanat';
        alb.avisos.push(`${al.codi_pett} ${al.model}: no és a la comanda ${al.num_comanda}`);
        continue;
      }
      let rest = al.quantitat;
      for (const l of cands) {
        const pend = l.quantitat - l.enviat;
        if (pend <= 0) continue;
        const q = Math.min(rest, pend);
        const a = {
          num_albara: alb.num, data: alb.data, data_entrada: alb.data_entrada || null, q,
          data_conf: l.data_conf, desviacio: dies(l.data_conf, alb.data),
          lead: dies(com.data, alb.data), transport: dies(alb.data, alb.data_entrada),
        };
        l.assignacions.push(a); al.assignacions.push({ linia_comanda_id: l.id, ...a });
        l.enviat += q; rest -= q;
        if (rest <= 0) break;
      }
      al.estat = 'assignada';
      if (rest > 0) {
        al.sobrant = rest; al.estat = 'sobrant';
        alb.avisos.push(`${al.codi_pett} ${al.model}: envien ${rest} u. més del pendent de la comanda ${al.num_comanda}`);
      }
    }
  }

  // ---------- 3. Estat de cada línia ----------
  for (const l of linies) {
    l.pendent = r2(l.quantitat - l.enviat);
    l.rebut = sum(l.assignacions.filter(a => a.data_entrada), 'q');
    l.estat = l.enviat >= l.quantitat ? (l.rebut >= l.quantitat ? 'rebuda' : 'enviada')
      : l.enviat > 0 ? 'parcial' : l.conf.length ? 'confirmada' : 'sense_confirmar';
    l.endarrerida = l.pendent > 0 && !!l.data_prevista && dies(l.data_prevista, avui) > C.tolerancia_retard;
    l.dies_retard = l.endarrerida ? dies(l.data_prevista, avui) : 0;
    l.data_enviament = l.assignacions.length ? l.assignacions[l.assignacions.length - 1].data : null;
  }

  // ---------- 4. Alertes ----------
  const senseConf = [];
  for (const com of comandes.values()) {
    const sc = com.linies.filter(l => !l.conf.length && l.enviat < l.quantitat);
    const d = dies(com.data, avui);
    if (!com.confs.size && sc.length && d != null && d > C.dies_sense_conf)
      senseConf.push({ num: com.num, data: com.data, ref: com.ref, dies: d, linies: sc.length });
  }

  return {
    avui, config: C,
    comandes: [...comandes.values()].map(({ linies: ls, confs, ...c }) => ({ ...c, confirmacions: [...confs], n_linies: ls.length })),
    linies, confirmacions, albarans,
    alertes: {
      sense_confirmar: senseConf.sort((a, b) => b.dies - a.dies),
      endarrerides: linies.filter(l => l.endarrerida).sort((a, b) => b.dies_retard - a.dies_retard),
    },
  };
}

function groupBy(arr, k) {
  const m = new Map();
  for (const x of arr) { if (!m.has(x[k])) m.set(x[k], []); m.get(x[k]).push(x); }
  return m;
}
function sum(arr, k) { return arr.reduce((a, x) => a + (x[k] || 0), 0); }
function fmt(n) { return (Math.round(n * 10000) / 10000).toLocaleString('es-ES', { maximumFractionDigits: 4 }); }

// Resum dels dimecres (text pla) a partir de l'estat calculat
export function resumSetmanal(e) {
  const fi = new Date(Date.parse(e.avui) + 7 * DIA).toISOString().slice(0, 10);
  const surten = e.linies.filter(l => l.pendent > 0 && l.data_prevista && l.data_prevista >= e.avui && l.data_prevista <= fi);
  const d = s => s ? s.split('-').reverse().join('/') : '—';
  const ln = l => `  · ${l.num_comanda}  ${l.codi_pf || ''} ${l.codi_pett}  ${l.descripcio}  — ${l.pendent} u.  prevista ${d(l.data_prevista)}${l.endarrerida ? `  (+${l.dies_retard} d)` : ''}${l.grup ? `  [${l.grup}]` : ''}`;
  const out = [`Control de compres Pettinaroli — resum del ${d(e.avui)}`, ''];
  out.push(`ENDARRERITS (${e.alertes.endarrerides.length})`);
  out.push(...(e.alertes.endarrerides.length ? e.alertes.endarrerides.map(ln) : ['  Cap']), '');
  out.push(`SURTEN AQUESTA SETMANA (${surten.length})`);
  out.push(...(surten.length ? surten.map(ln) : ['  Cap']), '');
  out.push(`COMANDES SENSE CONFIRMACIÓ (${e.alertes.sense_confirmar.length})`);
  out.push(...(e.alertes.sense_confirmar.length
    ? e.alertes.sense_confirmar.map(c => `  · ${c.num} del ${d(c.data)} — ${c.dies} dies — ${c.ref || ''}`) : ['  Cap']));
  const inc = e.confirmacions.filter(c => c.estat_calc === 'incidencia');
  out.push('', `CONFIRMACIONS AMB INCIDÈNCIES PENDENTS DE REVISAR (${inc.length})`);
  out.push(...(inc.length ? inc.map(c => `  · ${c.num} (${c.comandes.join(', ')}): ${c.incidencies.length} incidència/es`) : ['  Cap']));
  return { assumpte: `Compres Pettinaroli: ${e.alertes.endarrerides.length} endarrerits, ${surten.length} surten aquesta setmana`, text: out.join('\n') };
}

// Converteix un document llegit (P.llegir) en files de cada taula.
export function files(doc, usuari, ara) {
  const m = { creat_per: usuari, creat_el: ara };
  if (doc.tipus === 'comanda') return {
    comandes: [{ num: doc.num, data: doc.data, proveidor: doc.proveidor || null, ref: doc.ref || null,
      adreca: doc.adreca || null, base_imposable: doc.base_imposable ?? null, anterior: 0, ...m }],
    linies_comanda: doc.linies.map(l => ({ num_comanda: doc.num, ordre: l.ordre, codi_pf: l.codi_pf,
      codi_pett: l.codi_pett, descripcio: l.descripcio, grup: l.grup, quantitat: l.quantitat,
      preu: l.preu, dte: l.dte, preu_net: l.preu_net })),
  };
  if (doc.tipus === 'confirmacio') return {
    confirmacions: [{ num: doc.num, data: doc.data, destinacio: doc.destinacio || null,
      imposable: doc.imposable ?? null, transportista: doc.transportista || null, revisada: 0, nota: null, ...m }],
    linies_confirmacio: doc.linies.map(l => ({ num_conf: doc.num, ordre: l.ordre, num_comanda: l.num_comanda,
      data_comanda: l.data_comanda, codi_pett: l.codi_pett, descripcio: l.descripcio, quantitat: l.quantitat,
      preu_net: l.preu_net, import: l.import, data_sortida: l.data_sortida })),
  };
  if (doc.tipus === 'albara') return {
    albarans: [{ num: doc.num, data: doc.data, destinacio: doc.destinacio || null, colls: doc.colls ?? null,
      pes_net: doc.pes_net ?? null, pes_brut: doc.pes_brut ?? null, transportista: doc.transportista || null,
      data_entrada: null, ...m }],
    linies_albara: doc.linies.map(l => ({ num_albara: doc.num, ordre: l.ordre, num_comanda: l.num_comanda,
      data_comanda: l.data_comanda, num_conf: l.num_conf, codi_pett: l.codi_pett, codi_pf: l.codi_pf,
      model: l.model, descripcio: l.descripcio, quantitat: l.quantitat, nota: l.nota || null })),
  };
  throw new Error('Tipus de document desconegut');
}
export const CLAU = { comanda: ['comandes', 'linies_comanda', 'num_comanda'],
  confirmacio: ['confirmacions', 'linies_confirmacio', 'num_conf'], albara: ['albarans', 'linies_albara', 'num_albara'] };
