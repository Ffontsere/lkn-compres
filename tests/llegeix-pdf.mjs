// Utilitat de proves: converteix un PDF en pàgines d'ítems {s,x,y} igual que fa el navegador
// i carrega els lectors des de src/parsers.js.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const arrel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function pagines(fitxer) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(fitxer)), verbosity: 0 }).promise;
  const out = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    out.push(tc.items.map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5] })));
  }
  return out;
}

// Mostra anonimitzada (tests/fixtures/<nom>.json): mateix format que pagines()
export function fixture(nom) {
  return JSON.parse(fs.readFileSync(path.join(arrel, 'tests/fixtures', nom + '.json'), 'utf8'));
}
export const privat = nom => path.join(arrel, 'tests/privats', nom);
export const hiHaPrivat = nom => fs.existsSync(privat(nom));

export function lectors() {
  const codi = fs.readFileSync(path.join(arrel, 'src/parsers.js'), 'utf8');
  const ctx = {};
  vm.runInNewContext(codi + '\nthis.P = P;', ctx);
  // els objectes creats dins vm tenen un altre Array/Object: es normalitzen amb JSON
  return new Proxy(ctx.P, { get: (o, k) => typeof o[k] === 'function'
    ? (...a) => JSON.parse(JSON.stringify(o[k](...a))) : o[k] });
}
