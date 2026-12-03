const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { initDatabase } = require('../src/database/db');

test('node:sqlite creates db automatically; persistence; transaction rollback', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amplopay-'));
  const dbPath = path.join(dir, 'nested', 'x.db');
  const db = initDatabase(dbPath);
  assert.ok(fs.existsSync(dbPath));

  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
  for (const t of ['charges','idempotency_keys','provider_events','provider_transactions','webhook_deliveries','webhook_attempts','ledger_entries','withdrawals','event_log']) {
    assert.ok(tables.includes(t), `missing table ${t}`);
  }

  db.prepare(`INSERT INTO charges (id, idempotency_key, body_hash, amount_cents, method, status, customer_name, customer_email, customer_document, created_at, updated_at)
              VALUES ('c1','k','h',100,'pix','PENDING','n','e','d','now','now')`).run();
  db.close();

  const db2 = initDatabase(dbPath);
  assert.equal(db2.prepare('SELECT COUNT(*) c FROM charges').get().c, 1);

  // transação rollback
  db2.exec('BEGIN');
  db2.prepare(`INSERT INTO charges (id, idempotency_key, body_hash, amount_cents, method, status, customer_name, customer_email, customer_document, created_at, updated_at)
               VALUES ('c2','k2','h',100,'pix','PENDING','n','e','d','now','now')`).run();
  db2.exec('ROLLBACK');
  assert.equal(db2.prepare("SELECT COUNT(*) c FROM charges WHERE id='c2'").get().c, 0);

  db2.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
