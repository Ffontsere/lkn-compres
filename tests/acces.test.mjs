// Proves d'accés del Worker (sense base de dades: només la porta d'entrada)
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

const env = { EDITORS: 'a@lkn.com, b@lkn.com', CONSULTA: 'c@lkn.com', ASSETS: { fetch: () => new Response('pàgina') } };
const req = (h = {}) => new Request('https://lkn-compres.ffontsere.workers.dev/', { headers: h });
const ctxDe = email => ({ access: { aud: 'x', getIdentity: async () => ({ email }) } });

test('Access sobre el Worker: editor i consulta entren', async () => {
  assert.equal((await worker.fetch(req(), env, ctxDe('A@lkn.com'))).status, 200);
  assert.equal((await worker.fetch(req(), env, ctxDe('c@lkn.com'))).status, 200);
});
test('usuari validat però no autoritzat: 403', async () => {
  assert.equal((await worker.fetch(req(), env, ctxDe('altre@gmail.com'))).status, 403);
});
test('sense Access ni JWT: 401', async () => {
  assert.equal((await worker.fetch(req(), env, {})).status, 401);
});
test('DEV_USER no serveix fora de localhost', async () => {
  assert.equal((await worker.fetch(req(), { ...env, DEV_USER: 'a@lkn.com' }, {})).status, 401);
});
test('consulta no pot modificar', async () => {
  const r = await worker.fetch(new Request('https://x.workers.dev/api/entrada', { method: 'POST', body: '{}' }), env, ctxDe('c@lkn.com'));
  assert.equal(r.status, 403);
});
