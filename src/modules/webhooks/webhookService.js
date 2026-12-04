const { generateId, signHmac } = require('../../utils/crypto');
const { nowIso, sleep } = require('../../config/env');
const { logEvent } = require('../support/eventLog');
const { getProducerConfig } = require('./producerConfig');

class WebhookService {
  constructor({ db, config }) {
    this.db = db;
    this.config = config;
    this.maxAttempts = 3;
    this.retryDelaysMs = config.webhookRetryDelaysMs?.length ? config.webhookRetryDelaysMs : [2000, 4000, 8000];
    this.webhookTimeoutMs = config.webhookTimeoutMs ?? 5000;
  }

  async dispatch(charge, eventType) {
    const producer = getProducerConfig(this.db, this.config);
    const payload = {
      event_id: generateId('evt'),
      event_type: eventType,
      charge_id: charge.id,
      amount_cents: charge.amount_cents,
      currency: charge.currency,
      method: charge.method,
      status: charge.status,
      provider_ref: charge.provider_ref ?? null,
      created_at: nowIso(),
      data: { customer: { name: charge.customer_name, email: charge.customer_email, document: charge.customer_document }, description: charge.description ?? null }
    };

    const rawBody = JSON.stringify(payload);
    const signature = signHmac(rawBody, producer.secret);
    const deliveryId = generateId('whd');
    const targetUrl = producer.url || this.config.defaultWebhookUrl;
    const now = nowIso();

    this.db.prepare(`INSERT INTO webhook_deliveries (id, event_id, charge_id, event_type, target_url, payload, signature, status, attempt_count, max_attempts, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, 3, ?, ?)`)
      .run(deliveryId, payload.event_id, charge.id, eventType, targetUrl, rawBody, signature, now, now);

    if (charge.id) {
      logEvent(this.db, { entityType: 'charge', entityId: charge.id, eventType: 'webhook.generated', actor: 'gateway', summary: `Webhook ${eventType} gerado`, metadata: { event_id: payload.event_id, target_url: targetUrl } });
    }

    await this.deliver(deliveryId, 'AUTO');
    return this.getDelivery(deliveryId);
  }

  async deliver(deliveryId, triggerType = 'AUTO', maxAttemptsOverride = null) {
    const delivery = this.getDelivery(deliveryId);
    if (!delivery) return null;
    const maxAttempts = maxAttemptsOverride ?? delivery.max_attempts ?? this.maxAttempts;

    for (let attempt = delivery.attempt_count + 1; attempt <= maxAttempts; attempt++) {
      const result = await this.performAttempt(delivery, attempt, triggerType);

      if (result.outcome === 'SUCCESS') {
        this.updateDelivery(deliveryId, { status: 'DELIVERED', attempt_count: attempt, last_http_status: result.httpStatus, last_error: null });
        return this.getDelivery(deliveryId);
      }

      this.updateDelivery(deliveryId, { attempt_count: attempt, last_http_status: result.httpStatus, last_error: result.errorMessage });

      if (attempt < maxAttempts) {
        await sleep(this.retryDelaysMs[Math.min(attempt - 1, this.retryDelaysMs.length - 1)] ?? 0);
      }
    }

    this.updateDelivery(deliveryId, { status: 'FAILED' });
    if (delivery.charge_id) {
      logEvent(this.db, { entityType: 'charge', entityId: delivery.charge_id, eventType: 'webhook.failed', actor: 'gateway', summary: 'Webhook esgotou 3 tentativas', metadata: { event_id: delivery.event_id } });
    }
    return this.getDelivery(deliveryId);
  }

  async performAttempt(delivery, attemptNumber, triggerType) {
    const started = Date.now();
    let httpStatus = null, responseBody = null, redirectLocation = null, outcome, errorMessage = null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.webhookTimeoutMs);

    try {
      const resp = await fetch(delivery.target_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Signature': delivery.signature, 'X-Event-Id': delivery.event_id, 'X-Event-Type': delivery.event_type },
        body: delivery.payload_json ?? JSON.stringify(delivery.payload),
        redirect: 'manual',
        signal: controller.signal
      });
      httpStatus = resp.status;
      responseBody = await resp.text().catch(() => null);

      if (httpStatus >= 300 && httpStatus < 400) {
        outcome = 'REDIRECT_BLOCKED';
        redirectLocation = resp.headers.get('location') || null;
        errorMessage = `Redirect HTTP ${httpStatus} não seguido por segurança.`;
      } else if (httpStatus >= 200 && httpStatus < 300) {
        outcome = 'SUCCESS';
      } else {
        outcome = 'HTTP_ERROR';
        errorMessage = `Produtor respondeu HTTP ${httpStatus}.`;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') { outcome = 'TIMEOUT'; errorMessage = `Timeout ${this.webhookTimeoutMs}ms.`; }
      else { outcome = 'NETWORK_ERROR'; errorMessage = err.message || 'Erro de rede.'; }
    } finally { clearTimeout(timer); }

    const durationMs = Date.now() - started;
    this.db.prepare(`INSERT INTO webhook_attempts (delivery_id, attempt_number, trigger_type, http_status, response_body, redirect_location, duration_ms, outcome, error_message, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(delivery.id, attemptNumber, triggerType, httpStatus, responseBody ? responseBody.slice(0, 2000) : null, redirectLocation, durationMs, outcome, errorMessage, nowIso());

    if (delivery.charge_id) {
      logEvent(this.db, {
        entityType: 'charge', entityId: delivery.charge_id, eventType: outcome === 'SUCCESS' ? 'webhook.attempt.success' : 'webhook.attempt.failed',
        actor: 'gateway', summary: `${triggerType === 'MANUAL' ? `Webhook reenvio manual (envio nº ${attemptNumber})` : `Webhook tentativa ${attemptNumber}/${delivery.max_attempts}`} ${outcome}${httpStatus !== null ? ` HTTP ${httpStatus}` : ''}`,
        metadata: { event_id: delivery.event_id, attempt_number: attemptNumber, trigger_type: triggerType, http_status: httpStatus, outcome, redirect_location: redirectLocation }
      });
    }

    return { outcome, httpStatus, errorMessage };
  }

  async resend(deliveryId) {
    const delivery = this.getDelivery(deliveryId);
    if (!delivery) return null;
    const result = await this.performAttempt(delivery, delivery.attempt_count + 1, 'MANUAL');
    if (result.outcome === 'SUCCESS') {
      this.updateDelivery(deliveryId, { status: 'DELIVERED', attempt_count: delivery.attempt_count + 1, last_http_status: result.httpStatus, last_error: null });
    } else {
      this.updateDelivery(deliveryId, { status: delivery.status === 'DELIVERED' ? 'DELIVERED' : 'FAILED', attempt_count: delivery.attempt_count + 1, last_http_status: result.httpStatus, last_error: result.errorMessage });
    }
    return this.getDelivery(deliveryId);
  }

  updateDelivery(id, updates) {
    this.db.prepare(`UPDATE webhook_deliveries SET status=COALESCE(?,status), attempt_count=COALESCE(?,attempt_count),
                     last_http_status=COALESCE(?,last_http_status), last_error=COALESCE(?,last_error), updated_at=? WHERE id=?`)
      .run(updates.status ?? null, updates.attempt_count ?? null, updates.last_http_status ?? null, updates.last_error ?? null, nowIso(), id);
  }

  getDelivery(id) {
    const d = this.db.prepare('SELECT * FROM webhook_deliveries WHERE id = ?').get(id);
    if (!d) return null;
    const attempts = this.db.prepare('SELECT * FROM webhook_attempts WHERE delivery_id = ? ORDER BY attempt_number ASC, id ASC').all(id);
    return { ...d, payload_json: d.payload, payload: JSON.parse(d.payload), attempts };
  }

  listDeliveries() {
    return this.db.prepare('SELECT id FROM webhook_deliveries ORDER BY created_at DESC LIMIT 200').all().map((r) => this.getDelivery(r.id));
  }
}

module.exports = { WebhookService };

