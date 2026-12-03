const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp, listen, api, validCharge } = require('./helpers');

test('Caso A: Pix confirmado no banco, gateway não avisado, nenhum envio; reconcile resolve', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  const created = await api(server, 'POST', '/charges', validCharge({ amount_cents: 19700, method: 'pix', customer: { name: 'Cliente da Loja Ana', email: 'cliente@example.com', document: '529.982.247-25' } }), { 'Idempotency-Key': 'caso-a' });
  const id = created.json.charge.id;

  const r = await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'pay_pix_silent' });
  assert.equal(r.json.outcome, 'PROVIDER_CONFIRMED_GATEWAY_NOT_NOTIFIED');

  const providerTx = app.locals.db.prepare('SELECT * FROM provider_transactions WHERE charge_id=?').get(id);
  assert.equal(providerTx.status, 'CONFIRMED');
  assert.equal(providerTx.amount_cents, 19700);

  const tl = await api(server, 'GET', `/support/${id}`);
  assert.equal(tl.json.charge.status, 'PENDING');
  assert.ok(tl.json.divergences.some((d) => d.type === 'PROVIDER_PAID_GATEWAY_NOT_PAID'));
  // nenhum webhook gerado (provedor silencioso) ou nenhuma entrega com sucesso
  const delivered = app.locals.db.prepare("SELECT COUNT(*) c FROM webhook_deliveries WHERE charge_id=? AND status='DELIVERED'").get(id).c;
  assert.equal(delivered, 0);

  const rec = await api(server, 'POST', `/charges/${id}/reconcile`, {});
  assert.equal(rec.json.charge.status, 'PAID');
});

test('Caso B (desejável): saque UNKNOWN após timeout não estorna; reconcile COMPLETED', async (t) => {
  // simula diretamente no repositório para validar regra de saque
  const app = buildApp();
  app.locals.db.prepare(`INSERT INTO ledger_entries (type, amount_cents, status, memo, created_at) VALUES ('CREDIT_SALE',100000,'AVAILABLE','seed',datetime('now'))`).run();
  const wr = app.locals.withdrawalRepository;

  const created = wr.createWithReserve({ idempotencyKey: 'wB', bodyHash: 'h', amountCents: 48000, currency: 'BRL' }, wr.getBalanceCents());
  const id = created.withdrawal.id;

  const unknown = wr.markUnknown(id, 'timeout 504');
  assert.equal(unknown.status, 'UNKNOWN');

  // reserva mantida: não há WITHDRAWAL_RELEASED
  const released = app.locals.db.prepare("SELECT COUNT(*) c FROM ledger_entries WHERE withdrawal_id=? AND type='WITHDRAWAL_RELEASED'").get(id).c;
  assert.equal(released, 0);

  const rec = wr.reconcile(id, 'COMPLETED');
  assert.equal(rec.withdrawal.status, 'COMPLETED');

  // não paga duas vezes: só uma reserva
  const reserves = app.locals.db.prepare("SELECT COUNT(*) c FROM ledger_entries WHERE withdrawal_id=? AND type='WITHDRAWAL_RESERVE'").get(id).c;
  assert.equal(reserves, 1);
});

test('Caso C test separado em webhooks; aqui garantimos event_log + timeline', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });
  const created = await api(server, 'POST', '/charges', validCharge({ method: 'pix' }), { 'Idempotency-Key': 'caso-c-timeline' });
  const id = created.json.charge.id;
  await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'pay_pix' });
  const tl = await api(server, 'GET', `/support/${id}`);
  assert.ok(tl.json.events.some((e) => e.event_type === 'charge.created'));
  assert.ok(tl.json.timeline.length >= 2);
});
