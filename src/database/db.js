const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

function schemaSql() {
  const candidates = [
    path.resolve(process.cwd(), 'database', 'schema.sql'),
    path.resolve(__dirname, '..', '..', 'database', 'schema.sql')
  ];
  for (const p of candidates) if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
  throw new Error('database/schema.sql não encontrado.');
}

function initDatabase(dbPath) {
  const resolved = dbPath === ':memory:' ? ':memory:' : path.resolve(process.cwd(), dbPath);
  if (resolved !== ':memory:') fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const db = new DatabaseSync(resolved);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (resolved !== ':memory:') { try { db.exec('PRAGMA journal_mode = WAL;'); } catch (_) {} }
  db.exec(schemaSql());
  return db;
}

function withTransaction(db, fn) {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (err) { try { db.exec('ROLLBACK'); } catch (_) {} throw err; }
}

module.exports = { initDatabase, withTransaction };
