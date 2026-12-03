function nowIso() { return new Date().toISOString(); }

// Taxa PLANO: percentual + fixa, em centavos inteiros. percentBps=400 => 4%.
function computeFee(amountCents, { feePercentBps = 400, feeFixedCents = 50 } = {}) {
  const percentPart = Math.round((amountCents * feePercentBps) / 10000);
  const feeTotal = percentPart + feeFixedCents;
  return { percentPart, fixedPart: feeFixedCents, feeTotal, netCents: amountCents - feeTotal };
}

// saldo a liberar -> disponivel apos prazo. Ledger IMUTAVEL:
// liberacao = NOVOS lancamentos RELEASE (-valor PENDING + RELEASE +valor AVAILABLE); nunca UPDATE/DELETE.
function releasePending(db, now = Date.now(), releaseDelayMs = 60000) {
  // Bancos criados por versões antigas do schema não têm release_of/RELEASE; não podemos gravar liberações, mas o saldo ainda deve ser lido.
  const hasReleaseOf = db.prepare('PRAGMA table_info(ledger_entries)').all().some((c) => c.name === 'release_of');
  if (!hasReleaseOf) return;

  const rows = db.prepare(`SELECT e.* FROM ledger_entries e
                           WHERE e.status='PENDING' AND e.type IN ('CREDIT_SALE','FEE')
                             AND NOT EXISTS (SELECT 1 FROM ledger_entries r WHERE r.type='RELEASE' AND r.release_of=e.id)`).all();
  for (const r of rows) {
    const created = Date.parse(r.created_at);
    if (!Number.isFinite(created) || now - created < releaseDelayMs) continue;

    const releaseAt = new Date().toISOString();
    const original = Number(r.amount_cents) || 0;

    // par: cancela a parte PENDING (-original PENDING) e adiciona a parte AVAILABLE (+original AVAILABLE)
    db.prepare(`INSERT INTO ledger_entries (charge_id, withdrawal_id, type, account, amount_cents, status, memo, created_at, release_of)
                VALUES (?, ?, 'RELEASE', ?, ?, 'PENDING', ?, ?, ?)`)
      .run(r.charge_id ?? null, r.withdrawal_id ?? null, r.account ?? 'producer', -original, `Liberacao cancela pendente lancamento ${r.id}`, releaseAt, r.id);

    db.prepare(`INSERT INTO ledger_entries (charge_id, withdrawal_id, type, account, amount_cents, status, memo, created_at, release_of)
                VALUES (?, ?, 'RELEASE', ?, ?, 'AVAILABLE', ?, ?, ?)`)
      .run(r.charge_id ?? null, r.withdrawal_id ?? null, r.account ?? 'producer', original, `Liberacao disponivel lancamento ${r.id}`, releaseAt, r.id);
  }
}

function postSaleAndFee(db, charge, { feePercentBps = 400, feeFixedCents = 50, releaseDelayMs = 60000 } = {}) {
  const existing = db.prepare("SELECT id FROM ledger_entries WHERE charge_id = ? AND type='CREDIT_SALE'").get(charge.id);
  if (existing) return;

  const fee = computeFee(charge.amount_cents, { feePercentBps, feeFixedCents });
  const now = nowIso();

  // nao apaga; so adiciona lancamentos. Venda bruta e taxa seguem o mesmo ciclo: PENDING -> AVAILABLE via RELEASE.
  db.prepare(`INSERT INTO ledger_entries (charge_id, type, amount_cents, status, memo, created_at) VALUES (?, 'CREDIT_SALE', ?, 'PENDING', ?, ?)`)
    .run(charge.id, charge.amount_cents, `Venda bruta ${charge.id}`, now);
  db.prepare(`INSERT INTO ledger_entries (charge_id, type, amount_cents, status, memo, created_at) VALUES (?, 'FEE', ?, 'PENDING', ?, ?)`)
    .run(charge.id, -fee.feeTotal, `Taxa ${feePercentBps / 100}% + ${feeFixedCents}c`, now);

  // releaseDelayMs e usado por releasePending(); a liberacao e registrada como novos lancamentos RELEASE.
}

function getBalance(db, { releaseDelayMs = 60000 } = {}) {
  releasePending(db, Date.now(), releaseDelayMs);
  const rows = db.prepare('SELECT type, status, SUM(amount_cents) AS total FROM ledger_entries GROUP BY type, status').all();
  const available = db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS total FROM ledger_entries WHERE status IN ('AVAILABLE','POSTED','RELEASED')").get().total;
  const pending = db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS total FROM ledger_entries WHERE status='PENDING'").get().total;

  const availableCents = Number(available) || 0;
  const pendingCents = Number(pending) || 0;

  return {
    currency: 'BRL',
    available_cents: availableCents,
    pending_release_cents: pendingCents,
    total_cents: availableCents + pendingCents,
    breakdown: rows
  };
}

function getLedger(db) {
  return db.prepare('SELECT * FROM ledger_entries ORDER BY id ASC').all();
}

module.exports = { computeFee, postSaleAndFee, releasePending, getBalance, getLedger };
