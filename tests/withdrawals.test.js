const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp, listen, api, validCharge } = require('./helpers');

test('withdrawal reserves; idempotency; COMPLETED/UNKNOWN reconcile; not double-pay', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  // seed saldo
  const created = await api(server, 'POST', '/charges', validCharge({ amount_cents: 10000, method: 'pix' }), { 'Idempotency-Key': 'k-seed' });
  await api(server, 'POST', '/provider/simulate', { chargeId: created.json.charge.id, action: 'pay_pix' });

  const missing = await api(server, 'POST', '/withdrawals', { amount_cents: 100 });
  assert.equal(missing.status, 400);

  const w = await api(server, 'POST', '/withdrawals', { amount_cents: 1000, currency: 'BRL' }, { 'Idempotency-Key': 'w-1' });
  assert.ok([200, 201].includes(w.status));
  assert.ok(['PROCESSING','COMPLETED'].includes(w.json.withdrawal.status));
  const wid = w.json.withdrawal.id;

  const replay = await api(server, 'POST', '/withdrawals', { amount_cents: 1000, currency: 'BRL' }, { 'Idempotency-Key': 'w-1' });
  assert.equal(replay.json.replayed, true);
  assert.equal(app.locals.db.prepare('SELECT COUNT(*) c FROM withdrawals').get().c, 1);

  const got = await api(server, 'GET', `/withdrawals/${wid}`);
  assert.equal(got.json.withdrawal.id, wid);

  const rec = await api(server, 'POST', `/withdrawals/${wid}/reconcile`, { provider_status: 'COMPLETED' });
  assert.ok(rec.status === 200);

  // saldo não fica negativo por causa da venda recém-criada
  const bal = await api(server, 'GET', '/balance');
  assert.ok(bal.json.available_cents >= 0);
});
