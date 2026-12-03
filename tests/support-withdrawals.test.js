const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp, listen, api, validCharge } = require('./helpers');

async function seedBalance(server, { amountCents = 10000, key = 'seed' } = {}) {
  const created = await api(server, 'POST', '/charges', validCharge({ amount_cents: amountCents, method: 'pix' }), { 'Idempotency-Key': key });
  assert.equal(created.status, 201);
  await api(server, 'POST', '/provider/simulate', { chargeId: created.json.charge.id, action: 'pay_pix' });
  return created.json.charge.id;
}

function countLedger(app, withdrawalId, type) {
  return app.locals.db.prepare('SELECT COUNT(*) c FROM ledger_entries WHERE withdrawal_id=? AND type=?').get(withdrawalId, type).c;
}

test('suporte de saque devolve resumo, lançamentos e linha do tempo', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  await seedBalance(server);
  const created = await api(server, 'POST', '/withdrawals', { amount_cents: 1000, currency: 'BRL' }, { 'Idempotency-Key': 'w-sup' });
  assert.equal(created.status, 201);
  const id = created.json.withdrawal.id;
  assert.equal(created.json.withdrawal.status, 'COMPLETED');

  const support = await api(server, 'GET', `/support/${id}`);
  assert.equal(support.status, 200);
  assert.equal(support.json.type, 'withdrawal');
  assert.equal(support.json.withdrawal.id, id);
  assert.equal(support.json.withdrawal.amount_cents, 1000);
  assert.equal(support.json.is_uncertain, false);
  assert.ok(support.json.ledger.some((e) => e.type === 'WITHDRAWAL_RESERVE'));
  assert.ok(support.json.events.some((e) => e.event_type === 'withdrawal.created'));
  assert.ok(support.json.events.some((e) => e.event_type === 'withdrawal.completed'));
  assert.ok(support.json.timeline.length >= 2);

  const order = support.json.timeline.map((e) => String(e.created_at));
  assert.deepEqual(order, [...order].sort());
});

test('provider_action timeout deixa UNKNOWN com reserva; reconcile COMPLETED não cria segunda reserva', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  await seedBalance(server, { key: 'seed-timeout' });
  const created = await api(server, 'POST', '/withdrawals', { amount_cents: 1000, currency: 'BRL', provider_action: 'timeout' }, { 'Idempotency-Key': 'w-timeout' });
  assert.equal(created.status, 201);
  const id = created.json.withdrawal.id;
  assert.equal(created.json.withdrawal.status, 'UNKNOWN');
  assert.equal(created.json.withdrawal.provider_status, 'UNKNOWN');

  assert.equal(countLedger(app, id, 'WITHDRAWAL_RESERVE'), 1);
  assert.equal(countLedger(app, id, 'WITHDRAWAL_RELEASED'), 0);

  const support = await api(server, 'GET', `/support/${id}`);
  assert.equal(support.json.is_uncertain, true);
  assert.ok(support.json.divergences.some((d) => d.type === 'WITHDRAWAL_UNKNOWN_RESERVE_HELD'));

  const reconciled = await api(server, 'POST', `/withdrawals/${id}/reconcile`, { provider_status: 'COMPLETED' });
  assert.equal(reconciled.status, 200);
  assert.equal(reconciled.json.reconciled, true);
  assert.equal(reconciled.json.withdrawal.status, 'COMPLETED');

  assert.equal(countLedger(app, id, 'WITHDRAWAL_RESERVE'), 1);
  assert.equal(countLedger(app, id, 'WITHDRAWAL_RELEASED'), 0);
});

test('provider_action refuse devolve o saldo e grava WITHDRAWAL_RELEASED', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  await seedBalance(server, { key: 'seed-refuse' });
  const before = await api(server, 'GET', '/balance');

  const created = await api(server, 'POST', '/withdrawals', { amount_cents: 1000, currency: 'BRL', provider_action: 'refuse' }, { 'Idempotency-Key': 'w-refuse' });
  assert.equal(created.status, 201);
  const id = created.json.withdrawal.id;
  assert.equal(created.json.withdrawal.status, 'REFUSED');

  const released = app.locals.db.prepare("SELECT amount_cents FROM ledger_entries WHERE withdrawal_id=? AND type='WITHDRAWAL_RELEASED'").all(id);
  assert.equal(released.length, 1);
  assert.equal(released[0].amount_cents, 1000);

  const after = await api(server, 'GET', '/balance');
  assert.equal(after.json.available_cents, before.json.available_cents);

  const support = await api(server, 'GET', `/support/${id}`);
  assert.ok(!support.json.divergences.some((d) => d.type === 'REFUSED_WITHOUT_RELEASE'));
});

test('suporte de ID inexistente devolve 404 ENTITY_NOT_FOUND', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  const missing = await api(server, 'GET', '/support/wth_naoexiste');
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error.code, 'ENTITY_NOT_FOUND');
  assert.ok(missing.json.error.message.length > 0);
});

test('suporte de cobrança mantém o contrato atual', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  const id = await seedBalance(server, { key: 'seed-charge-support' });
  const support = await api(server, 'GET', `/support/${id}`);
  assert.equal(support.status, 200);
  assert.equal(support.json.type, undefined);
  for (const key of ['charge', 'provider', 'webhooks', 'ledger', 'events', 'timeline', 'divergences', 'is_uncertain']) {
    assert.ok(key in support.json, `campo ausente: ${key}`);
  }
  assert.equal(support.json.charge.id, id);
  assert.equal(support.json.charge.status, 'PAID');
  assert.equal(support.json.is_uncertain, false);
});

test('provider_action fica fora do body_hash: replay não repete a ação do provedor', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  await seedBalance(server, { key: 'seed-replay' });

  const first = await api(server, 'POST', '/withdrawals', { amount_cents: 1000, currency: 'BRL', provider_action: 'timeout' }, { 'Idempotency-Key': 'w-replay' });
  assert.equal(first.status, 201);
  assert.equal(first.json.withdrawal.status, 'UNKNOWN');
  const id = first.json.withdrawal.id;

  const replay = await api(server, 'POST', '/withdrawals', { amount_cents: 1000, currency: 'BRL', provider_action: 'refuse' }, { 'Idempotency-Key': 'w-replay' });
  assert.equal(replay.status, 200);
  assert.equal(replay.json.replayed, true);
  assert.equal(replay.json.withdrawal.id, id);
  assert.equal(replay.json.withdrawal.status, 'UNKNOWN');
  assert.equal(countLedger(app, id, 'WITHDRAWAL_RESERVE'), 1);
  assert.equal(countLedger(app, id, 'WITHDRAWAL_RELEASED'), 0);
  assert.equal(app.locals.db.prepare('SELECT COUNT(*) c FROM withdrawals').get().c, 1);
});

test('GET /withdrawals lista mais recentes primeiro e provider_action inválido retorna 422', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  await seedBalance(server, { key: 'seed-list' });
  const first = await api(server, 'POST', '/withdrawals', { amount_cents: 100, currency: 'BRL' }, { 'Idempotency-Key': 'w-list-1' });
  const second = await api(server, 'POST', '/withdrawals', { amount_cents: 200, currency: 'BRL' }, { 'Idempotency-Key': 'w-list-2' });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);

  const listed = await api(server, 'GET', '/withdrawals');
  assert.equal(listed.status, 200);
  assert.ok(Array.isArray(listed.json.withdrawals));
  assert.ok(listed.json.withdrawals.length >= 2);
  assert.equal(listed.json.withdrawals[0].id, second.json.withdrawal.id);

  const invalid = await api(server, 'POST', '/withdrawals', { amount_cents: 100, currency: 'BRL', provider_action: 'explode' }, { 'Idempotency-Key': 'w-invalid' });
  assert.equal(invalid.status, 422);
  assert.equal(invalid.json.error.code, 'VALIDATION_ERROR');
});
