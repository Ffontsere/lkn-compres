// ==PARSERS-INICI==
// Lectors dels 3 formats fixos (sense IA). Entrada: pàgines amb ítems de text {s,x,y}
// tal com els dona pdf.js (x,y en punts, y creix cap amunt).
const P = (() => {
  const RE_DATA = /^\d{2}\/\d{2}\/\d{2,4}$/;
  const RE_PETT = /^\d{9,10}[A-Z]?$/;

  function num(s) {
    if (s == null || s === '') return null;
    const t = String(s).replace(/\./g, '').replace(',', '.').trim();
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  // dd/mm/yy o dd/mm/yyyy -> yyyy-mm-dd
  function iso(d) {
    if (!d) return null;
    const m = String(d).match(/^(\d{2})\/(\d{2})\/(\d{2,4})$/);
    if (!m) return null;
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${y}-${m[2]}-${m[1]}`;
  }
  function rows(items) {
    const it = items.filter(i => i.s && i.s.trim()).map(i => ({ s: i.s.trim(), x: i.x, y: i.y }))
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const out = [];
    for (const i of it) {
      const r = out[out.length - 1];
      if (r && Math.abs(r.y - i.y) <= 2) r.t.push(i); else out.push({ y: i.y, t: [i] });
    }
    out.forEach(r => r.t.sort((a, b) => a.x - b.x));
    return out;
  }
  const txt = r => r.t.map(t => t.s).join(' ');
  const inX = (r, a, b) => r.t.filter(t => t.x >= a && t.x < b);
  const joinX = (r, a, b) => inX(r, a, b).map(t => t.s).join(' ').trim();
  const find = (rs, re) => rs.findIndex(r => r.t.some(t => re.test(t.s)));

  function detectar(pages) {
    const all = pages.flat().map(i => i.s).join(' ');
    if (/Pedido compra n/i.test(all)) return 'comanda';
    if (/CONFERMA ORDINE/i.test(all)) return 'confirmacio';
    if (/DDT\d{2}-\d+/.test(all) && /Vs\. Ordine/i.test(all)) return 'albara';
    return null;
  }

  // ---------- Comanda de compra LKN (A3) ----------
  function comanda(pages) {
    const res = { tipus: 'comanda', linies: [], avisos: [] };
    let grup = '', base = null;
    pages.forEach((items, pi) => {
      const rs = rows(items);
      if (pi === 0) {
        const iN = find(rs, /^Pedido compra n/);
        if (iN >= 0) { const t = rs[iN].t.find(t => /^\d{4}\/\d+$/.test(t.s)); res.num = t && t.s; }
        const iR = find(rs, /^Ref\. Pedido:/);
        if (iR >= 0) res.ref = txt(rs[iR]).replace(/^Ref\. Pedido:\s*/, '').trim();
        const iF = rs.findIndex(r => r.t.some(t => t.s === 'Fecha'));
        if (iF >= 0) {
          for (let k = iF + 1; k < Math.min(iF + 4, rs.length); k++) {
            const d = rs[k].t.find(t => RE_DATA.test(t.s) && t.x < 100);
            if (d) { res.data = iso(d.s); break; }
          }
        }
        const iD = find(rs, /^Dirección Envío/);
        const iP = rs.findIndex(r => r.t.some(t => t.s === 'Proveedor:'));
        if (iD >= 0) {
          const adr = [];
          for (let k = iD + 1; k < (iP > iD ? iP : iD + 6); k++) {
            const s = joinX(rs[k], 225, 455); if (s) adr.push(s);
          }
          const s = joinX(rs[iP] || { t: [] }, 225, 455).replace('Proveedor:', '').trim();
          if (s) adr.push(s);
          res.adreca = adr.join(', ');
        }
        if (iP >= 0) {
          for (let k = iP + 1; k < Math.min(iP + 4, rs.length); k++) {
            const s = joinX(rs[k], 225, 455); if (s) { res.proveidor = s; break; }
          }
        }
      }
      const iH = rs.findIndex(r => r.t.some(t => t.s === 'Código') && r.t.some(t => /^Su Ref/.test(t.s)));
      if (iH < 0) return;
      let iE = rs.findIndex(r => r.t.some(t => /^Observaciones/.test(t.s)));
      if (iE < 0) iE = rs.length;
      let last = null;
      for (let k = iH + 1; k < iE; k++) {
        const r = rs[k];
        const codi = inX(r, 0, 90).map(t => t.s).join('');
        const desc = joinX(r, 90, 320);
        if (!codi) { if (last && desc) last.descripcio += ' ' + desc; continue; }
        if (codi === '0') {            // línia de comentari: client / agent / obra
          grup = desc; last = null; continue;
        }
        const quant = num(joinX(r, 405, 455)), preu = num(joinX(r, 455, 495));
        const dte = num(joinX(r, 495, 540)) || 0, total = num(joinX(r, 540, 600));
        last = {
          ordre: res.linies.length + 1, codi_pf: codi, descripcio: desc,
          codi_pett: joinX(r, 320, 405) || null, quantitat: quant, preu, dte, total,
          preu_net: preu == null ? null : Math.round(preu * (1 - dte / 100) * 10000) / 10000,
          grup: grup || null,
        };
        res.linies.push(last);
      }
      const iB = rs.findIndex(r => r.t.some(t => t.s === 'Base imponible'));
      if (iB >= 0 && rs[iB + 1]) {
        const lx = rs[iB].t.find(t => t.s === 'Base imponible').x;
        const v = rs[iB + 1].t.find(t => Math.abs(t.x - lx) < 45);
        if (v) base = num(v.s);
      }
    });
    res.base_imposable = base;
    const suma = Math.round(res.linies.reduce((a, l) => a + (l.total || 0), 0) * 100) / 100;
    if (!res.num) res.avisos.push('No s\'ha trobat el número de comanda');
    if (!res.data) res.avisos.push('No s\'ha trobat la data de la comanda');
    if (base != null && Math.abs(suma - base) > 0.011)
      res.avisos.push(`La suma de línies (${suma.toFixed(2)}) no quadra amb la base imposable (${base.toFixed(2)}): revisa la lectura`);
    res.linies.forEach(l => {
      if (!l.codi_pett) res.avisos.push(`Línia ${l.codi_pf} sense codi Pettinaroli (Su Ref.)`);
      if (l.quantitat == null) res.avisos.push(`Línia ${l.codi_pf} sense quantitat`);
    });
    return res;
  }

  // ---------- Confirmació de comanda Pettinaroli ----------
  function confirmacio(pages) {
    const res = { tipus: 'confirmacio', linies: [], avisos: [] };
    let imponibile = null;
    pages.forEach((items, pi) => {
      const rs = rows(items);
      if (pi === 0) {
        const iN = find(rs, /^CE\d{2}-\d+$/);
        if (iN >= 0) {
          res.num = rs[iN].t.find(t => /^CE\d{2}-\d+$/.test(t.s)).s;
          const d = rs[iN].t.find(t => RE_DATA.test(t.s)); res.data = d && iso(d.s);
        }
        const iE = rs.findIndex(r => r.t.some(t => t.s === 'DOCUMENTO ESTERNO'));
        if (iE >= 0) {
          for (let k = iE + 1; k < Math.min(iE + 4, rs.length); k++) {
            const t = rs[k].t.find(t => /^\d{4}\/\d+$/.test(t.s));
            if (t) { res.doc_extern = t.s; break; }
          }
        }
        const lab = rs.flatMap(r => r.t).find(t => t.s === 'DESTINAZIONE');
        if (lab) {
          const ys = iE >= 0 ? rs[iE].y : lab.y - 110;
          res.destinacio = rs.filter(r => r.y < lab.y - 2 && r.y > ys - 12)
            .map(r => joinX(r, lab.x - 10, 2000)).filter(Boolean).join(', ') || null;
        }
      }
      const iH = rs.findIndex(r => r.t.some(t => t.s === 'DESCRIZIONE') && r.t.some(t => t.s === 'U.M.'));
      if (iH < 0) return;
      let iF = rs.findIndex(r => r.t.some(t => t.s === 'IMPONIBILE'));
      if (iF < 0) iF = rs.length;
      let last = null;
      for (let k = iH + 1; k < iF; k++) {
        const r = rs[k];
        const codi = inX(r, 125, 240).find(t => RE_PETT.test(t.s));
        const data = inX(r, 760, 2000).find(t => RE_DATA.test(t.s));
        if (codi) {
          const n = s => num(joinX(r, ...s));
          last = {
            ordre: res.linies.length + 1, codi_pett: codi.s, descripcio: joinX(r, 240, 430),
            um: joinX(r, 430, 470), quantitat: n([470, 515]), preu_net: n([515, 570]),
            dte: n([570, 640]) || 0, import: n([640, 725]),
            data_sortida: data ? iso(data.s) : null, num_comanda: null, data_comanda: null,
          };
          res.linies.push(last);
          continue;
        }
        const ref = r.t.find(t => t.x < 130 && /^\d{4}\/\d+\s*-\s*\d{2}\/\d{2}\/\d{2}/.test(t.s));
        if (ref && last) {
          const m = ref.s.match(/^(\d{4}\/\d+)\s*-\s*(\d{2}\/\d{2}\/\d{2,4})/);
          last.num_comanda = m[1]; last.data_comanda = iso(m[2]);
          const extra = joinX(r, 240, 430); if (extra) last.descripcio += ' ' + extra;
        } else if (last) {
          const extra = joinX(r, 240, 430); if (extra) last.descripcio += ' ' + extra;
        }
      }
      if (iF < rs.length && rs[iF + 1]) {
        const v = rs[iF + 1].t.find(t => num(t.s) != null); if (v) imponibile = num(v.s);
      }
      const iS = rs.findIndex(r => r.t.some(t => t.s === 'SPEDIZIONIERE'));
      if (iS >= 0 && rs[iS + 1]) {
        const lx = rs[iS].t.find(t => t.s === 'SPEDIZIONIERE').x;
        res.transportista = inX(rs[iS + 1], lx - 10, 2000).filter(t => num(t.s) == null).map(t => t.s).join(' ') || res.transportista;
      }
    });
    res.imposable = imponibile;
    res.linies.forEach(l => { if (!l.num_comanda) l.num_comanda = res.doc_extern || null; });
    const suma = Math.round(res.linies.reduce((a, l) => a + (l.import || 0), 0) * 100) / 100;
    if (!res.num) res.avisos.push('No s\'ha trobat el número de confirmació (CE..)');
    if (imponibile != null && Math.abs(suma - imponibile) > 0.011)
      res.avisos.push(`La suma de línies (${suma.toFixed(2)}) no quadra amb l'imposable (${imponibile.toFixed(2)}): revisa la lectura`);
    res.linies.forEach(l => { if (!l.data_sortida) res.avisos.push(`Línia ${l.codi_pett} sense data de sortida`); });
    return res;
  }

  // ---------- Albarà (DDT) Pettinaroli ----------
  function albara(pages) {
    const res = { tipus: 'albara', linies: [], avisos: [] };
    let cur = { num_comanda: null, data_comanda: null, num_conf: null };
    const senseCodi = [];
    let codisSolts = 0;
    pages.forEach((items, pi) => {
      const rs = rows(items);
      if (pi === 0) {
        const iN = find(rs, /^DDT\d{2}-\d+$/);
        if (iN >= 0) {
          res.num = rs[iN].t.find(t => /^DDT\d{2}-\d+$/.test(t.s)).s;
          const d = rs[iN].t.find(t => RE_DATA.test(t.s)); res.data = d && iso(d.s);
        }
        const lab = rs.flatMap(r => r.t).find(t => t.s === 'SPEDIRE A');
        if (lab) {
          const iA = rs.findIndex(r => r.t.some(t => t.s === 'AGENTE'));
          const yMin = iA >= 0 ? rs[iA].y - 40 : lab.y - 90;
          res.destinacio = rs.filter(r => r.y < lab.y - 2 && r.y > yMin)
            .map(r => joinX(r, lab.x - 5, 2000)).filter(Boolean).join(', ') || null;
        }
      }
      const iH = rs.findIndex(r => r.t.some(t => t.s === 'CODICE') && r.t.some(t => /^QTA/.test(t.s)));
      if (iH < 0) return;
      let iF = rs.findIndex(r => r.t.some(t => t.s === 'TIPO TRASPORTO'));
      if (iF < 0) iF = rs.length;
      for (let k = iH + 1; k < iF; k++) {
        const r = rs[k], s = txt(r);
        let m;
        if ((m = s.match(/Vs\.\s*Ordine\s*Nr\.\s*(\S+)\s*di\s*(\d{2}\/\d{2}\/\d{2,4})?/i))) {
          cur = { num_comanda: m[1], data_comanda: iso(m[2]), num_conf: null }; continue;
        }
        if ((m = s.match(/Ns\.\s*ordine\s*nr\.\s*(CE\d{2}-\d+)/i))) { cur.num_conf = m[1]; continue; }
        const um = inX(r, 490, 540)[0], q = inX(r, 540, 2000)[0];
        if (um && q && num(q.s) != null) {
          const l = {
            ordre: res.linies.length + 1, model: joinX(r, 0, 140), descripcio: joinX(r, 140, 490),
            um: um.s, quantitat: num(q.s), codi_pett: null, codi_pf: null, ...cur,
          };
          res.linies.push(l); senseCodi.push(l); continue;
        }
        const c = r.t.length === 1 && r.t[0].x < 140 && r.t[0].s.match(/^(\d{9,10}[A-Z]?)-\s*(.*)$/);
        if (c) {
          codisSolts++;
          const l = senseCodi.shift();
          if (l) { l.codi_pett = c[1]; if (/^PF-\d+/.test(c[2])) l.codi_pf = c[2].match(/^PF-\d+/)[0]; }
          else res.avisos.push(`Codi ${c[1]} sense línia a què assignar-lo`);
          continue;
        }
        const last = res.linies[res.linies.length - 1];
        if (last && inX(r, 140, 490).length) last.nota = ((last.nota || '') + ' ' + s).trim();
      }
      if (iF < rs.length && rs[iF + 1] && !rs[iF + 1].t.some(t => t.s === 'SPEDIZIONIERE')) {
        const lr = rs[iF], vr = rs[iF + 1];
        // cada valor va a l'etiqueta de capçalera més propera per l'esquerra
        const labels = lr.t.slice().sort((a, b) => a.x - b.x);
        const col = (lbl) => {
          const v = vr.t.find(t => { const l = labels.filter(l => l.x <= t.x + 5).pop(); return l && l.s === lbl; });
          return v ? num(v.s) : null; };
        res.colls = col('NR. COLLI'); res.pes_net = col('PESO NETTO'); res.pes_brut = col('PESO LORDO');
      }
      const iS = rs.findIndex(r => r.t.some(t => t.s === 'SPEDIZIONIERE'));
      if (iS >= 0 && rs[iS + 1] && rs[iS + 1].t[0].x < 100 && !/^NOTE$/.test(rs[iS + 1].t[0].s))
        res.transportista = rs[iS + 1].t[0].s;
    });
    if (!res.num) res.avisos.push('No s\'ha trobat el número d\'albarà (DDT..)');
    senseCodi.forEach(l => res.avisos.push(`Línia «${l.model}» sense codi Pettinaroli`));
    if (codisSolts !== res.linies.length)
      res.avisos.push(`Línies (${res.linies.length}) i codis (${codisSolts}) no quadren: revisa la lectura`);
    res.linies.forEach(l => { if (!l.num_comanda) res.avisos.push(`Línia «${l.model}» sense comanda de referència`); });
    return res;
  }

  function llegir(pages) {
    const t = detectar(pages);
    if (t === 'comanda') return comanda(pages);
    if (t === 'confirmacio') return confirmacio(pages);
    if (t === 'albara') return albara(pages);
    return { tipus: null, avisos: ['Document no reconegut: no és una comanda LKN, una confirmació ni un albarà de Pettinaroli'], linies: [] };
  }
  return { llegir, detectar, comanda, confirmacio, albara, iso, num, rows };
})();
// ==PARSERS-FI==
