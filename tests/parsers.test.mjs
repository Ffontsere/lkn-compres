// Proves de regressió dels lectors amb les mostres anonimitzades (tests/fixtures/*.json:
// documents reals amb preus inventats i noms genèrics). Executar: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, lectors } from './llegeix-pdf.mjs';

const P = lectors();

test('comanda LKN 2026/7104', async () => {
  const r = P.llegir(fixture('comanda-2026-7104'));
  assert.equal(r.tipus, 'comanda');
  assert.deepEqual(r.avisos, []);
  assert.equal(r.num, '2026/7104');
  assert.equal(r.data, '2026-11-30');
  assert.equal(r.proveidor, 'FRATELLI PETTINAROLI SPA - IT');
  assert.equal(r.base_imposable, 933.82);
  assert.equal(r.linies.length, 5);
  assert.deepEqual(r.linies.map(l => l.codi_pett),
    ['8504200240C', '8503700240C', '3701594050C', '3702594050C', '3705094050C']);
  assert.deepEqual(r.linies.map(l => l.quantitat), [44, 6, 7, 4, 3]);
  assert.equal(r.linies[0].grup, 'Agente Pere Exemple – Obra Exemple');
  assert.equal(r.linies[2].grup, 'Client Exemple');
  assert.equal(r.linies[2].descripcio, 'VALV. ESF. FXF 1/2´ M.51L con hasta prolongada. Maneta verde');
  assert.equal(r.linies[2].preu_net, 10.1308);
});

test('confirmació CE26-00945', async () => {
  const r = P.llegir(fixture('conf-CE26-00945'));
  assert.equal(r.tipus, 'confirmacio');
  assert.deepEqual(r.avisos, []);
  assert.equal(r.num, 'CE26-00945');
  assert.equal(r.data, '2026-11-30');
  assert.equal(r.doc_extern, '2026/7104');
  assert.equal(r.destinacio, null);
  assert.equal(r.imposable, 933.64);
  assert.equal(r.linies.length, 5);
  assert.ok(r.linies.every(l => l.num_comanda === '2026/7104' && l.data_sortida === '2027-01-22'));
  assert.deepEqual(r.linies.map(l => l.preu_net), [10.07, 24.53, 10.13, 20.95, 62.89]);
});

test('albarà DDT26-01953 (3 pàgines, 12 comandes)', async () => {
  const r = P.llegir(fixture('albara-DDT26-01953'));
  assert.equal(r.tipus, 'albara');
  assert.deepEqual(r.avisos, []);
  assert.equal(r.num, 'DDT26-01953');
  assert.equal(r.data, '2026-12-02');
  assert.equal(r.linies.length, 22);
  assert.equal(new Set(r.linies.map(l => l.num_comanda)).size, 12);
  assert.equal(r.colls, 3); assert.equal(r.pes_net, 359.87); assert.equal(r.pes_brut, 449);
  // salt de pàgina: el codi de dalt de la pàg. 2 és de l'última línia de la pàg. 1
  const l7 = r.linies[6];
  assert.equal(l7.model, '63/2F 3/4" X DN20 X KV4'); assert.equal(l7.codi_pett, '6401790550C');
  assert.equal(r.linies[7].codi_pett, '6400800520C');
  // codi PF darrere el guió
  assert.equal(r.linies[18].codi_pett, '3701592000C'); assert.equal(r.linies[18].codi_pf, 'PF-324690');
  // comanda sense data ("di" buit)
  assert.equal(r.linies[0].num_comanda, '2026/6963'); assert.equal(r.linies[0].data_comanda, null);
  assert.equal(r.linies[0].num_conf, 'CE26-00658');
  assert.ok(r.linies.every(l => l.codi_pett));
  assert.equal(r.linies.reduce((a, l) => a + l.quantitat, 0), 263);
});
