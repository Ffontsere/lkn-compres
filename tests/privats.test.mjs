// Proves amb els PDFs REALS de tests/privats/ (no es pugen a GitHub). Si no hi són, se salten.
// Per afegir un PDF real que es llegeixi malament: deseu-lo a tests/privats/ i afegiu-ne la prova aquí.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pagines, lectors, privat, hiHaPrivat } from './llegeix-pdf.mjs';

const P = lectors();
const prova = (nom, fn) => test(nom, { skip: !hiHaPrivat(nom) && 'no hi ha el PDF privat' }, async () => fn(P.llegir(await pagines(privat(nom)))));

// Sense valors reals (aquest fitxer és públic): «cap avís» ja vol dir que la suma de línies
// quadra amb el total del document i que cada línia té codi, quantitat i data.
prova('comanda-2026-7104.pdf', r => {
  assert.deepEqual(r.avisos, []); assert.equal(r.tipus, 'comanda'); assert.equal(r.linies.length, 5);
});
prova('conf-CE26-00945.pdf', r => {
  assert.deepEqual(r.avisos, []); assert.equal(r.tipus, 'confirmacio'); assert.equal(r.linies.length, 5);
});
prova('albara-DDT26-01953.pdf', r => {
  assert.deepEqual(r.avisos, []); assert.equal(r.tipus, 'albara'); assert.equal(r.linies.length, 22);
  assert.equal(new Set(r.linies.map(l => l.num_comanda)).size, 12);
});
