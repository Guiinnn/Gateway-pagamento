const { AppError } = require('../../middlewares/errorHandler');
const { generateId, hashBody } = require('../../utils/crypto');
const { nowIso } = require('../../config/env');
const { withTransaction } = require('../../database/db');
const { CHARGE_STATES, assertValidTransition } = require('./chargeStateMachine');
const { logEvent } = require('../support/eventLog');

class ChargeRepository {
  constructor(db) { this.db = db; }

  findById(id) { return this.db.prepare('SELECT * FROM charges WHERE id = ?').get(id) || null; }
  findByIdempotencyKey(key) { return this.db.prepare('SELECT * FROM charges WHERE idempotency_key = ?').get(key) || null; }
  list(limit = 100) { return this.db.prepare('SELECT * FROM charges ORDER BY created_at DESC LIMIT ?').all(Number(limit) || 100); }

  createPending(data) {
    return withTransaction(this.db, () => {
      const existing = this.findByIdempotencyKey(data.idempotencyKey);
      if (existing) {
        if (existing.body_hash !== data.bodyHash) {
          throw new AppError('Idempotency-Key já usada com corpo diferente.', 409, 'IDEMPOTENCY_KEY_CONFLICT');
        }
        return { replayed: true, charge: existing };
      }

      const id = generateId('chg');
      const now = nowIso();
      const pixCode = data.method === 'pix' ? `00020126PIX.FICTICIO.AMPLOPAY.${id}` : null;

      this.db.prepare(`INSERT INTO charges (
          id, idempotency_key, body_hash, amount_cents, currency, method, status,
          customer_name, customer_email, customer_document, description, pix_code,
          provider_ref, provider_status, error_message, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)`)
        .run(id, data.idempotencyKey, data.bodyHash, data.amountCents, data.currency, data.method, CHARGE_STATES.PENDING,
          data.customer.name, data.customer.email, data.customer.document, data.description ?? null, pixCode, now, now);

      this.db.prepare(`INSERT INTO idempotency_keys (key, scope, body_hash, resource_id, response_status, response_body, created_at)
                       VALUES (?, 'charge', ?, ?, 201, NULL, ?)`)
        .run(data.idempotencyKey, data.bodyHash, id, now);

      logEvent(this.db, {
        entityType: 'charge', entityId: id, eventType: 'charge.created', actor: 'gateway',
        fromStatus: null, toStatus: CHARGE_STATES.PENDING,
        summary: `Cobrança criada (${data.method}) ${data.amountCents} centavos`,
        metadata: { idempotency_key: data.idempotencyKey, amount_cents: data.amountCents, method: data.method }
      });

      return { replayed: false, charge: this.findById(id) };
    });
  }

  transition(id, toStatus, { providerRef, providerStatus, errorMessage, eventType, actor = 'gateway', summary, metadata, allowOnlyFromProviderCheck = false } = {}) {
    return withTransaction(this.db, () => {
      const current = this.findById(id);
      if (!current) throw new AppError('Cobrança não encontrada.', 404, 'CHARGE_NOT_FOUND');

      if (toStatus === CHARGE_STATES.UNKNOWN && current.status === CHARGE_STATES.PENDING) {
        // permitido PENDING -> UNKNOWN
      } else if (current.status === CHARGE_STATES.UNKNOWN) {
        if (!allowOnlyFromProviderCheck) throw new AppError('UNKNOWN só sai por consulta ao provedor.', 409, 'UNKNOWN_REQUIRES_PROVIDER_CHECK');
      }

      assertValidTransition(current.status, toStatus);

      const now = nowIso();
      this.db.prepare(`UPDATE charges SET status = ?, provider_ref = COALESCE(?, provider_ref), provider_status = COALESCE(?, provider_status),
                       error_message = ?, updated_at = ? WHERE id = ?`)
        .run(toStatus, providerRef ?? null, providerStatus ?? null, errorMessage ?? null, now, id);

      logEvent(this.db, {
        entityType: 'charge', entityId: id, eventType: eventType ?? 'charge.status_changed', actor,
        fromStatus: current.status, toStatus, summary: summary ?? `${current.status} -> ${toStatus}`, metadata
      });

      return this.findById(id);
    });
  }
}

module.exports = { ChargeRepository, hashBody };
