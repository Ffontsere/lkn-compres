// Proves del creuament amb els documents reals + escenaris sintètics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, lectors } from './llegeix-pdf.mjs';
import { calcular, files, resumSetmanal } from '../src/logica.js';

const P = lectors();
const com = P.llegir(fixture('comanda-2026-7104'));
const conf = P.llegir(fixture('conf-CE26-00945'));
const alb = P.llegir(fixture('albara-DDT26-01953'));

function raw(...docs) {
  const r = { comandes: [], linies_comanda: [], confirmacions: [], linies_confirmacio: [], albarans: [], linies_albara: [], canvis_data: [] };
  let id = 1;
  for (const d of docs) for (const [t, rows] of Object.entries(files(d, 'prova@lkn', '2026-12-14T10:00:00Z')))
    r[t].push(...rows.map(x => t === 'linies_comanda' ? { id: id++, ...x } : x));
  return r;
}
const cfg = { inici: '2026-11-01' };   // perquè la comanda de mostra (30/11) compti als indicadors

test('confirmació correcta: arrodoniment de preus dins tolerància', () => {
  const e = calcular(raw(com, conf), cfg, '2026-12-14');
  const cf = e.confirmacions[0];
  assert.deepEqual(cf.incidencies, []);
  assert.equal(cf.estat_calc, 'ok');
  assert.ok(e.linies.every(l => l.data_prevista === '2027-01-22' && l.estat === 'confirmada'));
  assert.equal(e.alertes.endarrerides.length, 0);
});

test('detecta preu, quantitat, línia que falta i destinació', () => {
  const c2 = structuredClone(conf);
  c2.linies[0].preu_net = 8.50;                 // preu diferent
  c2.linies[1].quantitat = 4;                   // en confirmen menys
  c2.linies.splice(4, 1);                       // falta una línia
  c2.destinacio = 'OBRA C/ MAJOR 1, BILBAO';    // enviament directe
  const cf = calcular(raw(com, c2), cfg, '2026-12-14').confirmacions[0];
  const t = cf.incidencies.join('\n');
  assert.match(t, /Preu net 8,5 € ≠ comanda 10,074 €/);
  assert.match(t, /Confirmades 4 de 6 u\./);
  assert.match(t, /PF-326040 .*No apareix a cap confirmació/);
  assert.match(t, /Enviament directe a «OBRA/);
  assert.equal(cf.estat_calc, 'incidencia');
});

test('comanda sense confirmació > 7 dies', () => {
  const e = calcular(raw(com), cfg, '2026-12-14');
  assert.equal(e.alertes.sense_confirmar.length, 1);
  assert.equal(e.alertes.sense_confirmar[0].dies, 14);
  assert.equal(calcular(raw(com), cfg, '2026-12-05').alertes.sense_confirmar.length, 0);
});

test('albarà parcial: desviació, pendent, endarrerit i entrada a magatzem', () => {
  const a = { tipus: 'albara', num: 'DDT27-00010', data: '2027-01-29', linies: [
    { ordre: 1, num_comanda: '2026/7104', num_conf: 'CE26-00945', codi_pett: '8504200240C', model: 'FXMUP DN15', descripcio: '', quantitat: 20 },
    { ordre: 2, num_comanda: '2026/7104', num_conf: 'CE26-00945', codi_pett: '9999999999C', model: 'X', descripcio: '', quantitat: 1 },
  ] };
  const r = raw(com, conf, a);
  r.albarans[0].data_entrada = '2027-02-02';
  const e = calcular(r, cfg, '2027-02-05');
  const l = e.linies.find(x => x.codi_pett === '8504200240C');
  assert.equal(l.estat, 'parcial'); assert.equal(l.pendent, 24);
  assert.equal(l.assignacions[0].desviacio, 7); assert.equal(l.assignacions[0].transport, 4);
  assert.equal(l.assignacions[0].lead, 60);
  assert.ok(l.endarrerida); assert.equal(l.dies_retard, 14);
  assert.match(e.albarans[0].avisos.join(), /no és a la comanda/);
  // canvi manual de data: deixa d'estar endarrerida
  r.canvis_data.push({ linia_comanda_id: l.id, data_anterior: '2027-01-22', data_nova: '2027-02-20', motiu: 'correu', usuari: 'x', creat_el: '2027-02-01T09:00:00Z' });
  const l2 = calcular(r, cfg, '2027-02-05').linies.find(x => x.codi_pett === '8504200240C');
  assert.equal(l2.data_prevista, '2027-02-20'); assert.equal(l2.endarrerida, false);
  assert.equal(l2.data_conf, '2027-01-22');
});

test('albarà real: comandes anteriors a l\'inici queden marcades', () => {
  const e = calcular(raw(com, conf, alb), { inici: '2026-12-01' }, '2026-12-14');
  const ls = e.albarans[0].linies;
  assert.equal(ls.length, 22);
  // la comanda 7104 (30/11) és anterior a l'1/12; les de l'albarà també (per data o per número)
  assert.ok(ls.every(x => x.estat === 'anterior'), ls.filter(x => x.estat !== 'anterior').map(x => x.num_comanda).join());
  assert.ok(e.linies.every(l => l.anterior));
});

test('resum setmanal', () => {
  const r = resumSetmanal(calcular(raw(com, conf), cfg, '2027-01-20'));
  assert.match(r.text, /SURTEN AQUESTA SETMANA \(5\)/);
  assert.match(r.assumpte, /0 endarrerits, 5 surten/);
});

test('preu diferent en una línia ja confirmada del tot també es detecta', () => {
  const c2 = { tipus: 'confirmacio', num: 'CE26-99999', data: '2026-12-10', linies: [
    { ordre: 1, num_comanda: '2026/7104', data_comanda: '2026-11-30', codi_pett: '3705094050C', descripcio: 'x', quantitat: 5, preu_net: 53.10, data_sortida: '2027-03-15' }] };
  const cf = calcular(raw(com, conf, c2), cfg, '2026-12-14').confirmacions.find(c => c.num === 'CE26-99999');
  const t = cf.incidencies.join('\n');
  assert.match(t, /Preu net 53,1 € ≠ comanda 62,8891 €/);
  assert.match(t, /més del que s'ha demanat \(\+5\)/);
});
