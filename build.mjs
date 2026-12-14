// Genera public/index.html (un sol fitxer) inserint-hi els lectors de src/parsers.js
import fs from 'fs';
const t = fs.readFileSync('src/index.template.html', 'utf8');
const p = fs.readFileSync('src/parsers.js', 'utf8');
if (!t.includes('/*PARSERS*/')) throw new Error('Falta el marcador /*PARSERS*/');
fs.mkdirSync('public', { recursive: true });
fs.writeFileSync('public/index.html', t.replace('/*PARSERS*/', () => p));
console.log('public/index.html generat');
