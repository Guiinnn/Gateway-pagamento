-- Schema SQLite (node:sqlite) — AmploPay Payment Gateway simulador
-- Moeda em centavos INTEGER. Tudo fictício. event_log único para suporte.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS charges (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  body_hash TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL DEFAULT 'BRL',
  method TEXT NOT NULL CHECK (method IN ('pix','card')),
  status TEXT NOT NULL CHECK (status IN ('PENDING','PAID','DECLINED','EXPIRED','UNKNOWN','FAILED')),
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_document TEXT NOT NULL,
  description TEXT,
  pix_code TEXT,
  provider_ref TEXT,
  provider_status TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_charges_status ON charges(status);
CREATE INDEX IF NOT EXISTS idx_charges_created_at ON charges(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_charges_provider_ref ON charges(provider_ref);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  body_hash TEXT NOT NULL,
  resource_id TEXT,
  response_status INTEGER,
  response_body TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_events (
  provider_event_id TEXT PRIMARY KEY,
  charge_id TEXT,
  provider_ref TEXT,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('RECEIVED','PROCESSING','PROCESSED','FAILED')),
  payload TEXT NOT NULL,
  error_message TEXT,
  received_at TEXT NOT NULL,
  processed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_provider_events_charge ON provider_events(charge_id);

CREATE TABLE IF NOT EXISTS provider_transactions (
  provider_ref TEXT PRIMARY KEY,
  charge_id TEXT NOT NULL,
  idempotency_key TEXT,
  amount_cents INTEGER NOT NULL,
  method TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','CONFIRMED','DECLINED','ERROR_500')),
  simulated_action TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_provider_tx_charge ON provider_transactions(charge_id);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,
  charge_id TEXT,
  event_type TEXT NOT NULL,
  target_url TEXT NOT NULL,
  payload TEXT NOT NULL,
  signature TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','DELIVERED','FAILED')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_http_status INTEGER,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_charge ON webhook_deliveries(charge_id);

CREATE TABLE IF NOT EXISTS webhook_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  delivery_id TEXT NOT NULL REFERENCES webhook_deliveries(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('AUTO','RETRY','MANUAL')),
  http_status INTEGER,
  response_body TEXT,
  redirect_location TEXT,
  duration_ms INTEGER NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('SUCCESS','REDIRECT_BLOCKED','HTTP_ERROR','TIMEOUT','NETWORK_ERROR')),
  error_message TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_attempts_delivery ON webhook_attempts(delivery_id, id ASC);

CREATE TABLE IF NOT EXISTS producer_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS producer_received_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT,
  charge_id TEXT,
  signature_valid INTEGER NOT NULL,
  payload TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  charge_id TEXT,
  withdrawal_id TEXT,
  type TEXT NOT NULL CHECK (type IN ('CREDIT_SALE','FEE','WITHDRAWAL_RESERVE','WITHDRAWAL_COMPLETED','WITHDRAWAL_RELEASED','ADJUSTMENT','RELEASE')),
  account TEXT NOT NULL DEFAULT 'producer',
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('PENDING','AVAILABLE','POSTED','RELEASED')),
  memo TEXT,
  created_at TEXT NOT NULL,
  release_of INTEGER
);
CREATE INDEX IF NOT EXISTS idx_ledger_charge ON ledger_entries(charge_id);

CREATE TABLE IF NOT EXISTS withdrawals (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  body_hash TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL DEFAULT 'BRL',
  status TEXT NOT NULL CHECK (status IN ('PROCESSING','COMPLETED','REFUSED','UNKNOWN')),
  provider_ref TEXT,
  provider_status TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS event_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT 'gateway',
  from_status TEXT,
  to_status TEXT,
  summary TEXT NOT NULL,
  metadata TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_event_log_entity ON event_log(entity_type, entity_id, id ASC);
CREATE INDEX IF NOT EXISTS idx_event_log_type ON event_log(event_type);
