const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp, listen, api, validCharge } = require('./helpers');

async function create(t, key, overrides = {}) {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });
  const created = await api(server, 'POST', '/charges', validCharge(overrides), { 'Idempotency-Key': key });
  return { app, server, id: created.json.charge.id };
}

test('approve_card -> PAID', async (t) => {
  const { server, id } = await create(t, 'k-card', { method: 'card' });
  const r = await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'approve_card' });
  assert.equal(r.json.outcome, 'CONFIRMED');
  assert.equal(r.json.charge.status, 'PAID');
});

test('decline_card -> DECLINED', async (t) => {
  const { server, id } = await create(t, 'k-dec', { method: 'card' });
  const r = await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'decline_card' });
  assert.equal(r.json.outcome, 'DECLINED');
  assert.equal(r.json.charge.status, 'DECLINED');
});

test('pay_pix -> PAID (Pix confirma por aviso do provedor)', async (t) => {
  const { server, id } = await create(t, 'k-pix', { method: 'pix' });
  const r = await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'pay_pix' });
  assert.equal(r.json.charge.status, 'PAID');
});

test('timeout -> UNKNOWN, never DECLINED; reconcile -> PAID', async (t) => {
  const { server, id } = await create(t, 'k-timeout', { method: 'card' });
  const r = await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'timeout' });
  assert.equal(r.json.outcome, 'TIMEOUT');
  assert.equal(r.json.charge.status, 'UNKNOWN');
  assert.notEqual(r.json.charge.status, 'DECLINED');

  await new Promise((r2) => setTimeout(r2, 2100)); // provedor conclui depois
  const rec = await api(server, 'POST', `/charges/${id}/reconcile`, {});
  assert.equal(rec.json.charge.status, 'PAID');
});

test('error500 -> UNKNOWN, not DECLINED', async (t) => {
  const { server, id } = await create(t, 'k-500', { method: 'card' });
  const r = await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'error500' });
  assert.equal(r.json.outcome, 'ERROR_500');
  assert.equal(r.json.charge.status, 'UNKNOWN');
  assert.notEqual(r.json.charge.status, 'DECLINED');
});

test('delay resposta atrasada ainda confirma', async (t) => {
  const { server, id } = await create(t, 'k-delay', { method: 'card' });
  const r = await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'delay' });
  assert.ok(['CONFIRMED','CONFIRMED_LATE'].includes(r.json.outcome));
  assert.equal(r.json.charge.status, 'PAID');
});

test('payment.failed provider event -> FAILED terminal', async (t) => {
  const { app, server, id } = await create(t, 'k-failed-event', { method: 'card' });
  const ev = { id: 'pev_failed_1', type: 'payment.failed', event_type: 'payment.failed', chargeId: id, status: 'FAILED' };
  const r = await api(server, 'POST', '/provider/events', ev);
  assert.equal(r.status, 200);
  assert.equal(app.locals.db.prepare('SELECT status FROM charges WHERE id=?').get(id).status, 'FAILED');
  // terminal
  const again = await api(server, 'POST', '/provider/events', { id: 'pev_failed_2', type: 'payment.approved', chargeId: id, status: 'CONFIRMED' });
  assert.equal(again.status, 200);
  assert.equal(app.locals.db.prepare('SELECT status FROM charges WHERE id=?').get(id).status, 'FAILED');
});

test('provider event dedupe: aviso repetido não duplica', async (t) => {
  const { app, server, id } = await create(t, 'k-dedupe', { method: 'card' });
  const ev = { id: 'pev_fixed_1', type: 'payment.approved', event_type: 'payment.approved', chargeId: id, status: 'CONFIRMED' };

  const a = await api(server, 'POST', '/provider/events', ev);
  assert.equal(a.status, 200);
  const ledgerCount1 = app.locals.db.prepare("SELECT COUNT(*) c FROM ledger_entries WHERE charge_id=? AND type='CREDIT_SALE'").get(id).c;

  const b = await api(server, 'POST', '/provider/events', ev);
  assert.equal(b.json.duplicate, true);
  const ledgerCount2 = app.locals.db.prepare("SELECT COUNT(*) c FROM ledger_entries WHERE charge_id=? AND type='CREDIT_SALE'").get(id).c;

  assert.equal(ledgerCount1, ledgerCount2);
  assert.equal(app.locals.db.prepare('SELECT status FROM charges WHERE id=?').get(id).status, 'PAID');
});

test('ação de Pix em cobrança de cartão (e vice-versa) -> 422 e a cobrança continua PENDING', async (t) => {
  const { server, id } = await create(t, 'k-mismatch', { method: 'card' });
  const r = await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'pay_pix' });
  assert.equal(r.status, 422);
  assert.equal(r.json.error.code, 'ACTION_METHOD_MISMATCH');
  const c = await api(server, 'GET', `/charges/${id}`);
  assert.equal(c.json.charge.status, 'PENDING');

  const pix = await create(t, 'k-mismatch-2', { method: 'pix' });
  const r2 = await api(pix.server, 'POST', '/provider/simulate', { chargeId: pix.id, action: 'approve_card' });
  assert.equal(r2.status, 422);
  assert.equal(r2.json.error.code, 'ACTION_METHOD_MISMATCH');
});
