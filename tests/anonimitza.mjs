// Genera fixtures anonimitzades (JSON amb els ítems de text de cada pàgina) a partir dels PDFs reals
// de tests/privats/. Mateixa estructura i posicions; preus inventats (×1,23) i noms genèrics.
// Ús: node tests/anonimitza.mjs   (només cal si es volen regenerar les mostres públiques)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pagines, lectors } from './llegeix-pdf.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const P = lectors();
const K = 1.23;
const r = (n, d) => Math.round(n * 10 ** d) / 10 ** d;
const fmt = (n, d) => n.toFixed(d).replace('.', ',');
// Les substitucions de text (noms reals → genèrics) són privades: tests/privats/anonimitza.json
const TEXTOS = JSON.parse(fs.readFileSync(path.join(dir, 'privats/anonimitza.json'), 'utf8'));

function aplica(pags, mapa) {
  return pags.map(items => items.map(i => {
    let s = i.s;
    if (mapa.has(s.trim())) s = mapa.get(s.trim());
    for (const [a, b] of TEXTOS) s = s.split(a).join(b);
    return { s, x: Math.round(i.x * 10) / 10, y: Math.round(i.y * 10) / 10 };
  }).filter(i => i.s.trim()));
}

const pc = await pagines(path.join(dir, 'privats/comanda-2026-7104.pdf'));
const com = P.llegir(pc);
const mc = new Map(); let base = 0; const nets = new Map();
for (const l of com.linies) {
  const p2 = r(l.preu * K, 3), net = p2 * (1 - l.dte / 100), tot = r(l.quantitat * net, 2);
  mc.set(fmt(l.preu, 3), fmt(p2, 3)); mc.set(fmt(l.total, 2), fmt(tot, 2));
  base += tot; nets.set(l.codi_pett, net);
}
base = r(base, 2);
mc.set(fmt(com.base_imposable, 2), fmt(base, 2));
mc.set(fmt(r(com.base_imposable * 0.21, 2), 2), fmt(r(base * 0.21, 2), 2));

const pf = await pagines(path.join(dir, 'privats/conf-CE26-00945.pdf'));
const conf = P.llegir(pf);
const mf = new Map(); let imp = 0;
for (const l of conf.linies) {
  const n2 = r(nets.get(l.codi_pett), 2), im = r(l.quantitat * n2, 2);
  mf.set(fmt(l.preu_net, 2), fmt(n2, 2)); mf.set(fmt(l.import, 2), fmt(im, 2)); imp += im;
}
mf.set(fmt(conf.imposable, 2), fmt(r(imp, 2), 2));

const pa = await pagines(path.join(dir, 'privats/albara-DDT26-01953.pdf'));
const out = { 'comanda-2026-7104': aplica(pc, mc), 'conf-CE26-00945': aplica(pf, mf), 'albara-DDT26-01953': aplica(pa, new Map()) };
fs.mkdirSync(path.join(dir, 'fixtures'), { recursive: true });
for (const [n, v] of Object.entries(out)) fs.writeFileSync(path.join(dir, 'fixtures', n + '.json'), JSON.stringify(v));
console.log('Fixtures anonimitzades a tests/fixtures/');
