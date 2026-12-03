const { AppError } = require('../../middlewares/errorHandler');
const { generateId, hashBody } = require('../../utils/crypto');
const { nowIso } = require('../../config/env');
const { withTransaction } = require('../../database/db');
const { logEvent } = require('../support/eventLog');
const { computeFee, releasePending } = require('../ledger/ledger');

const WITHDRAWAL_STATES = Object.freeze({ PROCESSING: 'PROCESSING', COMPLETED: 'COMPLETED', REFUSED: 'REFUSED', UNKNOWN: 'UNKNOWN' });

class WithdrawalRepository {
  constructor(db, { releaseDelayMs = 60000 } = {}) { this.db = db; this.releaseDelayMs = releaseDelayMs; }

  findById(id) { return this.db.prepare('SELECT * FROM withdrawals WHERE id = ?').get(id) || null; }
  findByIdempotencyKey(key) { return this.db.prepare('SELECT * FROM withdrawals WHERE idempotency_key = ?').get(key) || null; }

  list(limit = 100) {
    return this.db.prepare('SELECT * FROM withdrawals ORDER BY created_at DESC, rowid DESC LIMIT ?').all(limit);
  }

  getBalanceCents() {
    releasePending(this.db, Date.now(), this.releaseDelayMs);
    const row = this.db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS total FROM ledger_entries WHERE status IN ('AVAILABLE','POSTED','RELEASED')").get();
    return Number(row.total) || 0;
  }

  createWithReserve(data, availableCents) {
    return withTransaction(this.db, () => {
      const existing = this.findByIdempotencyKey(data.idempotencyKey);
      if (existing) {
        if (existing.body_hash !== data.bodyHash) throw new AppError('Idempotency-Key já usada com corpo diferente.', 409, 'IDEMPOTENCY_KEY_CONFLICT');
        return { replayed: true, withdrawal: existing };
      }

      if (data.amountCents > availableCents) throw new AppError('Saldo disponível insuficiente.', 409, 'INSUFFICIENT_FUNDS');

      const id = generateId('wth');
      const now = nowIso();
      this.db.prepare(`INSERT INTO withdrawals (id, idempotency_key, body_hash, amount_cents, currency, status, created_at, updated_at)
                       VALUES (?, ?, ?, ?, ?, 'PROCESSING', ?, ?)`)
        .run(id, data.idempotencyKey, data.bodyHash, data.amountCents, data.currency, now, now);

      this.db.prepare(`INSERT INTO idempotency_keys (key, scope, body_hash, resource_id, created_at) VALUES (?, 'withdrawal', ?, ?, ?)`)
        .run(data.idempotencyKey, data.bodyHash, id, now);

      // reserva: débito pendente que reduz saldo disponível
      this.db.prepare(`INSERT INTO ledger_entries (withdrawal_id, type, amount_cents, status, memo, created_at) VALUES (?, 'WITHDRAWAL_RESERVE', ?, 'POSTED', ?, ?)`)
        .run(id, -data.amountCents, `Reserva saque ${id}`, now);

      logEvent(this.db, { entityType: 'withdrawal', entityId: id, eventType: 'withdrawal.created', summary: `Saque criado ${data.amountCents} centavos; saldo reservado`, metadata: { idempotency_key: data.idempotencyKey } });
      return { replayed: false, withdrawal: this.findById(id) };
    });
  }

  complete(id) {
    return withTransaction(this.db, () => {
      const w = this.findById(id);
      if (!w) throw new AppError('Saque não encontrado.', 404, 'WITHDRAWAL_NOT_FOUND');
      this.db.prepare("UPDATE withdrawals SET status='COMPLETED', provider_status='COMPLETED', updated_at=? WHERE id=?").run(nowIso(), id);
      logEvent(this.db, { entityType: 'withdrawal', entityId: id, eventType: 'withdrawal.completed', summary: 'Saque concluído; reserva efetivada como débito', fromStatus: w.status, toStatus: WITHDRAWAL_STATES.COMPLETED });
      return this.findById(id);
    });
  }

  refuse(id, reason = 'Recusado pelo provedor') {
    return withTransaction(this.db, () => {
      const w = this.findById(id);
      if (!w) throw new AppError('Saque não encontrado.', 404, 'WITHDRAWAL_NOT_FOUND');
      const now = nowIso();
      this.db.prepare("UPDATE withdrawals SET status='REFUSED', provider_status='REFUSED', error_message=?, updated_at=? WHERE id=?").run(reason, now, id);
      // devolve reserva
      this.db.prepare(`INSERT INTO ledger_entries (withdrawal_id, type, amount_cents, status, memo, created_at) VALUES (?, 'WITHDRAWAL_RELEASED', ?, 'POSTED', ?, ?)`)
        .run(id, w.amount_cents, `Liberação saque recusado ${id}`, now);
      logEvent(this.db, { entityType: 'withdrawal', entityId: id, eventType: 'withdrawal.refused', summary: 'Saque recusado; saldo reservado liberado', fromStatus: w.status, toStatus: WITHDRAWAL_STATES.REFUSED });
      return this.findById(id);
    });
  }

  markUnknown(id, reason = 'Timeout/consulta inconclusiva') {
    return withTransaction(this.db, () => {
      const w = this.findById(id);
      if (!w) throw new AppError('Saque não encontrado.', 404, 'WITHDRAWAL_NOT_FOUND');
      // NÃO estorna; reserva permanece.
      this.db.prepare("UPDATE withdrawals SET status='UNKNOWN', provider_status='UNKNOWN', error_message=?, updated_at=? WHERE id=?").run(reason, nowIso(), id);
      logEvent(this.db, { entityType: 'withdrawal', entityId: id, eventType: 'withdrawal.unknown', summary: 'Saque UNKNOWN; reserva mantida; só sai por consulta', fromStatus: w.status, toStatus: WITHDRAWAL_STATES.UNKNOWN });
      return this.findById(id);
    });
  }

  reconcile(id, providerStatus) {
    const w = this.findById(id);
    if (!w) throw new AppError('Saque não encontrado.', 404, 'WITHDRAWAL_NOT_FOUND');
    if (w.status !== WITHDRAWAL_STATES.UNKNOWN && w.status !== WITHDRAWAL_STATES.PROCESSING) {
      return { reconciled: false, withdrawal: w };
    }
    if (providerStatus === 'COMPLETED' || providerStatus === 'CONCLUIDO') return { reconciled: true, withdrawal: this.complete(id) };
    if (providerStatus === 'REFUSED' || providerStatus === 'RECUSADO' || providerStatus === 'FAILED') return { reconciled: true, withdrawal: this.refuse(id, 'Reconciliado com provedor') };
    return { reconciled: false, withdrawal: this.findById(id) };
  }
}

module.exports = { WithdrawalRepository, WITHDRAWAL_STATES, computeFee, hashBody };
