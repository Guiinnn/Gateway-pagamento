const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp, listen, api } = require('./helpers');

test('GET /support/:id devolve 200 para dado antigo/seed com campos nulos', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  const db = app.locals.db;
  const now = new Date().toISOString();
  db.exec('PRAGMA ignore_check_constraints=ON');

  db.prepare(`INSERT INTO charges (
    id, idempotency_key, body_hash, amount_cents, currency, method, status,
    customer_name, customer_email, customer_document, description,
    pix_code, provider_ref, provider_status, error_message, created_at, updated_at
  ) VALUES (?,?,?,?,'BRL',?,?,?,?,?,NULL,NULL,NULL,NULL,NULL,?,?)`)
    .run('chg_problem', 'k-problem', 'h', 19700, 'pix', 'PAID', 'Cliente Antigo', 'c@example.com', '00000000000', '2001-01-01T00:00:00.000Z', now);

  // Linha antiga/"seed" com memo nulo, created_at antigo, sem charge/withdrawal e status simples.
  db.prepare(`INSERT INTO ledger_entries (
    charge_id, withdrawal_id, type, account, amount_cents, status, memo, created_at, release_of
  ) VALUES (?,NULL,?,'producer',1,'POSTED',NULL,?,NULL)`)
    .run('chg_problem', 'seed', '2001-01-01T00:00:00.000Z');

  const r = await api(server, 'GET', '/support/chg_problem');
  assert.equal(r.status, 200);
  assert.equal(r.json.charge.id, 'chg_problem');
  assert.equal(r.json.charge.status, 'PAID');
  assert.ok(Array.isArray(r.json.ledger));
  assert.ok(Array.isArray(r.json.webhooks));
  assert.ok(Array.isArray(r.json.timeline));
  assert.ok(Array.isArray(r.json.divergences));
  assert.ok(r.json.ledger.some((e) => e.type === 'seed' && e.memo === null));
  assert.ok('is_uncertain' in r.json);
});
