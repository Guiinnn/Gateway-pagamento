const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp, listen, api, validCharge } = require('./helpers');

test('POST /charges requires Idempotency-Key + zod; GET /charges/:id; persistence; idempotency 200/409', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });
  const port = server.address().port;

  const missing = await api(server, 'POST', '/charges', validCharge());
  assert.equal(missing.status, 400);

  const invalid = await api(server, 'POST', '/charges', { amount_cents: -1, method: 'nope' }, { 'Idempotency-Key': 'k' });
  assert.equal(invalid.status, 422);

  const body = validCharge();
  const first = await api(server, 'POST', '/charges', body, { 'Idempotency-Key': 'idem-1' });
  assert.equal(first.status, 201);
  assert.equal(first.json.charge.status, 'PENDING');
  assert.equal(first.json.charge.amount_cents, 19700);
  const id = first.json.charge.id;

  const replay = await api(server, 'POST', '/charges', body, { 'Idempotency-Key': 'idem-1' });
  assert.equal(replay.status, 200);
  assert.equal(replay.json.replayed, true);
  assert.equal(replay.json.charge.id, id);
  assert.equal(app.locals.db.prepare('SELECT COUNT(*) c FROM charges').get().c, 1);

  const conflict = await api(server, 'POST', '/charges', validCharge({ amount_cents: 1000 }), { 'Idempotency-Key': 'idem-1' });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.json.error.code, 'IDEMPOTENCY_KEY_CONFLICT');

  const got = await api(server, 'GET', `/charges/${id}`);
  assert.equal(got.status, 200);
  assert.equal(got.json.charge.id, id);

  const notFound = await api(server, 'GET', '/charges/chg_missing');
  assert.equal(notFound.status, 404);

  const health = await api(server, 'GET', '/health');
  assert.equal(health.json.db, 'ok');

  assert.ok(port > 0);
});

test('POST /charges aceita e-mail com domínio .com.br/.edu.br e recusa e-mail sem domínio completo', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });
  const comprador = (email) => ({ name: 'Maria Souza', email, document: '529.982.247-25' });

  const ok1 = await api(server, 'POST', '/charges', validCharge({ customer: comprador('maria@empresa.com.br') }), { 'Idempotency-Key': 'k-mail-1' });
  assert.equal(ok1.status, 201);
  const ok2 = await api(server, 'POST', '/charges', validCharge({ customer: comprador('maria@ifsudestemg.edu.br') }), { 'Idempotency-Key': 'k-mail-2' });
  assert.equal(ok2.status, 201);

  const bad = await api(server, 'POST', '/charges', validCharge({ customer: comprador('maria@dominio') }), { 'Idempotency-Key': 'k-mail-3' });
  assert.equal(bad.status, 422);
});

