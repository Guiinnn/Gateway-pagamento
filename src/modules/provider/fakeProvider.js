const { AppError } = require('../../middlewares/errorHandler');
const { generateId } = require('../../utils/crypto');
const { nowIso, sleep } = require('../../config/env');
const { CHARGE_STATES } = require('../charges/chargeStateMachine');
const { logEvent } = require('../support/eventLog');

class FakeProvider {
  constructor({ db, repository, timeoutMs = 6000 }) {
    this.db = db;
    this.repository = repository;
    this.timeoutMs = timeoutMs;
  }

  async simulate(chargeId, action) {
    const charge = this.repository.findById(chargeId);
    if (!charge) throw new AppError('Cobrança não encontrada.', 404, 'CHARGE_NOT_FOUND');

    logEvent(this.db, { entityType: 'charge', entityId: charge.id, eventType: 'provider.request', actor: 'gateway', summary: `Provedor falso chamado: ${action}`, metadata: { action } });

    const providerRef = charge.provider_ref || generateId('prov');
    const now = nowIso();
    this.db.prepare(`INSERT INTO provider_transactions (provider_ref, charge_id, idempotency_key, amount_cents, method, status, simulated_action, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)
                     ON CONFLICT(provider_ref) DO UPDATE SET updated_at=excluded.updated_at, simulated_action=excluded.simulated_action`)
      .run(providerRef, charge.id, charge.idempotency_key, charge.amount_cents, charge.method, action, now, now);

    switch (action) {
      case 'approve_card':
        this.setProviderStatus(providerRef, 'CONFIRMED');
        return { outcome: 'CONFIRMED', provider_ref: providerRef };

      case 'decline_card':
        this.setProviderStatus(providerRef, 'DECLINED');
        return { outcome: 'DECLINED', provider_ref: providerRef };

      case 'pay_pix':
        this.setProviderStatus(providerRef, 'CONFIRMED');
        return { outcome: 'CONFIRMED', provider_ref: providerRef };

      case 'pay_pix_silent':
        this.setProviderStatus(providerRef, 'CONFIRMED');
        logEvent(this.db, { entityType: 'charge', entityId: charge.id, eventType: 'provider.silent', actor: 'fake-provider', summary: 'Banco recebeu no provedor; nenhum aviso ao gateway (Caso A).', metadata: { provider_ref: providerRef } });
        return { outcome: 'PROVIDER_CONFIRMED_GATEWAY_NOT_NOTIFIED', provider_ref: providerRef };

      case 'delay':
        await sleep(2000);
        this.setProviderStatus(providerRef, 'CONFIRMED');
        return { outcome: 'CONFIRMED_LATE', provider_ref: providerRef };

      case 'timeout': {
        const inner = (async () => { await sleep(this.timeoutMs + 1500); this.setProviderStatus(providerRef, 'CONFIRMED'); return { outcome: 'CONFIRMED_LATE' }; })();
        const result = await Promise.race([inner, sleep(this.timeoutMs).then(() => ({ timeout: true }))]);
        if (result && result.timeout) {
          logEvent(this.db, { entityType: 'charge', entityId: charge.id, eventType: 'provider.timeout', actor: 'fake-provider', summary: 'Timeout do provedor; resultado incerto.', metadata: { timeout_ms: this.timeoutMs } });
          return { outcome: 'TIMEOUT', provider_ref: providerRef };
        }
        return { outcome: 'CONFIRMED', provider_ref: providerRef };
      }

      case 'error500':
        this.db.prepare("UPDATE provider_transactions SET status='ERROR_500', updated_at=? WHERE provider_ref=?").run(nowIso(), providerRef);
        logEvent(this.db, { entityType: 'charge', entityId: charge.id, eventType: 'provider.error500', actor: 'fake-provider', summary: 'Provedor retornou erro HTTP 500; resultado incerto.', metadata: { provider_ref: providerRef } });
        return { outcome: 'ERROR_500', provider_ref: providerRef };

      default:
        return { outcome: 'NOOP', provider_ref: providerRef };
    }
  }

  setProviderStatus(providerRef, status) {
    this.db.prepare('UPDATE provider_transactions SET status = ?, updated_at = ? WHERE provider_ref = ?').run(status, nowIso(), providerRef);
  }

  async applyProviderEvent(payload) {
    const providerEventId = payload.id || payload.provider_event_id || generateId('pev');
    const existing = this.db.prepare('SELECT * FROM provider_events WHERE provider_event_id = ?').get(providerEventId);
    if (existing && existing.status === 'PROCESSED') return { duplicate: true, applied: false };

    const chargeId = payload.chargeId || payload.charge_id || null;
    const providerRef = payload.provider_ref || null;
    const eventType = payload.type || payload.event_type || 'provider.event';
    const status = payload.status || null;
    const now = nowIso();

    if (!existing) {
      this.db.prepare(`INSERT INTO provider_events (provider_event_id, charge_id, provider_ref, event_type, status, payload, received_at) VALUES (?, ?, ?, ?, 'RECEIVED', ?, ?)`)
        .run(providerEventId, chargeId, providerRef, eventType, JSON.stringify(payload), now);
    } else {
      this.db.prepare("UPDATE provider_events SET status='RECEIVED' WHERE provider_event_id=?").run(providerEventId);
    }

    const charge = (chargeId && this.repository.findById(chargeId)) ||
      (providerRef && this.db.prepare('SELECT * FROM charges WHERE provider_ref = ?').get(providerRef)) || null;

    if (!charge) {
      this.db.prepare("UPDATE provider_events SET status='FAILED', error_message='Cobrança não encontrada' WHERE provider_event_id=?").run(providerEventId);
      return { duplicate: false, applied: false };
    }

    if (providerRef) this.db.prepare('UPDATE charges SET provider_ref = ?, updated_at = ? WHERE id = ?').run(providerRef, nowIso(), charge.id);
    this.db.prepare("UPDATE provider_events SET status='PROCESSING' WHERE provider_event_id=?").run(providerEventId);

    const providerSaysConfirmed = eventType === 'payment.approved' || status === 'CONFIRMED';
    const providerSaysDeclined = eventType === 'payment.declined' || status === 'DECLINED';
    const providerSaysFailed = eventType === 'payment.failed' || status === 'FAILED';
    let applied = false;

    if (providerSaysConfirmed && (charge.status === CHARGE_STATES.PENDING || charge.status === CHARGE_STATES.UNKNOWN)) {
      this.repository.transition(charge.id, CHARGE_STATES.PAID, {
        providerRef: providerRef ?? charge.provider_ref, providerStatus: 'CONFIRMED', eventType: 'provider.event',
        actor: 'fake-provider', summary: 'Provedor confirmou pagamento (evento dedupe)', metadata: { provider_event_id: providerEventId }, allowOnlyFromProviderCheck: true
      });
      applied = true;
    } else if (providerSaysDeclined && (charge.status === CHARGE_STATES.PENDING || charge.status === CHARGE_STATES.UNKNOWN)) {
      this.repository.transition(charge.id, CHARGE_STATES.DECLINED, {
        providerRef: providerRef ?? charge.provider_ref, providerStatus: 'DECLINED', eventType: 'provider.event',
        actor: 'fake-provider', summary: 'Provedor recusou (evento dedupe)', metadata: { provider_event_id: providerEventId }, allowOnlyFromProviderCheck: true
      });
      applied = true;
    } else if (providerSaysFailed && (charge.status === CHARGE_STATES.PENDING || charge.status === CHARGE_STATES.UNKNOWN)) {
      this.repository.transition(charge.id, CHARGE_STATES.FAILED, {
        providerRef: providerRef ?? charge.provider_ref, providerStatus: 'FAILED', eventType: 'provider.event',
        actor: 'fake-provider', summary: 'Provedor reportou falha (evento dedupe); FAILED terminal', metadata: { provider_event_id: providerEventId }, allowOnlyFromProviderCheck: true
      });
      applied = true;
    } else {
      logEvent(this.db, { entityType: 'charge', entityId: charge.id, eventType: 'provider.event.ignored', actor: 'fake-provider', summary: 'Evento repetido/sem mudança; sem efeito duplicado.', metadata: { provider_event_id: providerEventId } });
    }

    this.db.prepare("UPDATE provider_events SET status='PROCESSED', processed_at=? WHERE provider_event_id=?").run(nowIso(), providerEventId);
    return { duplicate: false, applied };
  }

  getTransaction(ref) { return this.db.prepare('SELECT * FROM provider_transactions WHERE provider_ref = ?').get(ref) || null; }
}

module.exports = { FakeProvider };
