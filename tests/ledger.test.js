const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp, listen, api, validCharge } = require('./helpers');
const { computeFee } = require('../src/modules/ledger/ledger');

test('fee PLANO example 4% + R$0,50: R$197,00 -> taxa 838 -> líquido 18862', () => {
  const fee = computeFee(19700, { feePercentBps: 400, feeFixedCents: 50 });
  assert.equal(fee.percentPart, 788);
  assert.equal(fee.fixedPart, 50);
  assert.equal(fee.feeTotal, 838);
  assert.equal(fee.netCents, 18862);
});

test('ledger immutable + saldo a liberar/disponível + conciliação', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  const created = await api(server, 'POST', '/charges', validCharge({ method: 'pix' }), { 'Idempotency-Key': 'k-ledger' });
  const id = created.json.charge.id;
  await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'pay_pix' });

  const ledger = await api(server, 'GET', '/ledger');
  const entries = ledger.json.ledger;
  assert.ok(entries.some((e) => e.type === 'CREDIT_SALE' && e.amount_cents === 19700));
  assert.ok(entries.some((e) => e.type === 'FEE' && e.amount_cents === -838));

  const bal = await api(server, 'GET', '/balance');
  assert.equal(bal.json.currency, 'BRL');
  assert.ok('available_cents' in bal.json);
  assert.ok('pending_release_cents' in bal.json);
  // saldo líquido total 18862
  assert.equal(bal.json.total_cents, 18862);

  const rec = await api(server, 'GET', '/reconciliation');
  assert.ok(Array.isArray(rec.json.divergences));
});

test('saldo disponível nunca negativo por venda recém-criada; taxa segue mesmo ciclo; liberação imutável', async (t) => {
  const app = buildApp({ balanceReleaseDelayMs: 60000 });
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  const created = await api(server, 'POST', '/charges', validCharge({ amount_cents: 19700, method: 'pix' }), { 'Idempotency-Key': 'k-pending' });
  const id = created.json.charge.id;
  await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'pay_pix' });

  // logo após a venda: nada disponível; líquido (19700-838=18862) a liberar
  const before = await api(server, 'GET', '/balance');
  assert.ok(before.json.available_cents >= 0);
  assert.equal(before.json.available_cents, 0);
  assert.equal(before.json.pending_release_cents, 18862);
  assert.equal(before.json.total_cents, 18862);

  // taxa fica PENDING como a venda
  const fee = app.locals.db.prepare("SELECT status FROM ledger_entries WHERE charge_id=? AND type='FEE'").get(id);
  assert.equal(fee.status, 'PENDING');

  // liberação = NOVOS lançamentos; nenhum UPDATE em lançamentos antigos
  const { releasePending } = require('../src/modules/ledger/ledger');
  const countBefore = app.locals.db.prepare('SELECT COUNT(*) c FROM ledger_entries').get().c;
  releasePending(app.locals.db, Date.now() + 60001, 60000);
  const countAfter = app.locals.db.prepare('SELECT COUNT(*) c FROM ledger_entries').get().c;
  assert.ok(countAfter > countBefore);
  assert.equal(app.locals.db.prepare("SELECT status FROM ledger_entries WHERE charge_id=? AND type='CREDIT_SALE'").get(id).status, 'PENDING');
  assert.equal(app.locals.db.prepare("SELECT COUNT(*) c FROM ledger_entries WHERE type='RELEASE'").get().c, 4);

  // depois do prazo: disponível=18862, pendente=0, total=18862
  const after = await api(server, 'GET', '/balance');
  assert.equal(after.json.available_cents, 18862);
  assert.equal(after.json.pending_release_cents, 0);
  assert.equal(after.json.total_cents, 18862);

  // chamar de novo não duplica liberação
  const releaseCount = app.locals.db.prepare("SELECT COUNT(*) c FROM ledger_entries WHERE type='RELEASE'").get().c;
  releasePending(app.locals.db, Date.now() + 60001, 60000);
  assert.equal(app.locals.db.prepare("SELECT COUNT(*) c FROM ledger_entries WHERE type='RELEASE'").get().c, releaseCount);
});
