const { Router } = require('express');
const { AppError } = require('../../middlewares/errorHandler');
const { hashBody } = require('../../utils/crypto');
const { createChargeSchema } = require('../charges/chargeSchemas');
const { CHARGE_STATES } = require('../charges/chargeStateMachine');
const { postSaleAndFee } = require('../ledger/ledger');

function createChargeRouter({ repository, provider, webhookService, config }) {
  const router = Router();

  router.post('/', async (req, res, next) => {
    try {
      const idempotencyKey = req.get('Idempotency-Key');
      if (!idempotencyKey || !String(idempotencyKey).trim()) throw new AppError('Idempotency-Key obrigatório.', 400, 'IDEMPOTENCY_KEY_REQUIRED');

      const parsed = createChargeSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Dados da cobrança inválidos.', 422, 'VALIDATION_ERROR', parsed.error.issues);

      const data = parsed.data;
      const bodyHash = hashBody({ amount_cents: data.amount_cents, currency: data.currency, method: data.method, customer: data.customer, description: data.description ?? null });

      const { replayed, charge } = repository.createPending({
        idempotencyKey: String(idempotencyKey).trim(), bodyHash,
        amountCents: data.amount_cents, currency: data.currency, method: data.method,
        customer: data.customer, description: data.description
      });

      return res.status(replayed ? 200 : 201).json({ replayed, charge: serializeCharge(charge) });
    } catch (err) { next(err); }
  });

  router.get('/', (req, res, next) => {
    try { return res.json({ charges: repository.list(Number(req.query.limit) || 100).map(serializeCharge) }); }
    catch (err) { next(err); }
  });

  router.get('/:id', (req, res, next) => {
    try {
      const charge = repository.findById(req.params.id);
      if (!charge) throw new AppError('Cobrança não encontrada.', 404, 'CHARGE_NOT_FOUND');
      return res.json({ charge: serializeCharge(charge) });
    } catch (err) { next(err); }
  });

  router.post('/:id/reconcile', async (req, res, next) => {
    try {
      const charge = repository.findById(req.params.id);
      if (!charge) throw new AppError('Cobrança não encontrada.', 404, 'CHARGE_NOT_FOUND');

      const providerRef = charge.provider_ref;
      const tx = providerRef ? provider.getTransaction(providerRef) : null;

      const providerStatus = tx?.status;
      let target = null;
      if (providerStatus === 'CONFIRMED') target = CHARGE_STATES.PAID;
      else if (providerStatus === 'DECLINED' || providerStatus === 'ERROR_500') target = CHARGE_STATES.DECLINED;
      else if (providerStatus === 'FAILED') target = CHARGE_STATES.FAILED;

      if (!target) {
        return res.status(200).json({ resolved: false, message: `Sem resultado conclusivo do provedor (${providerStatus ?? 'INDEFINIDO'}).`, charge: serializeCharge(charge), provider: tx });
      }

      if (charge.status === CHARGE_STATES.UNKNOWN || charge.status === CHARGE_STATES.PENDING) {
        const updated = repository.transition(charge.id, target, {
          providerRef, providerStatus, eventType: 'charge.reconciled', actor: 'support',
          summary: `Reconciliado com provedor: ${target}`, metadata: { provider_status: providerStatus }, allowOnlyFromProviderCheck: true
        });
        if (target === CHARGE_STATES.PAID) {
          postSaleAndFee(repository.db, updated, { feePercentBps: config.feePercentBps, feeFixedCents: config.feeFixedCents, releaseDelayMs: config.balanceReleaseDelayMs });
          await webhookService.dispatch(updated, 'payment.approved');
        } else if (target === CHARGE_STATES.FAILED) {
          await webhookService.dispatch(updated, 'payment.failed');
        } else {
          await webhookService.dispatch(updated, 'payment.declined');
        }
        return res.json({ resolved: true, charge: serializeCharge(repository.findById(charge.id)), provider: tx });
      }

      return res.json({ resolved: true, charge: serializeCharge(charge), provider: tx });
    } catch (err) { next(err); }
  });

  return router;
}

function serializeCharge(c) {
  if (!c) return null;
  return {
    id: c.id, idempotency_key: c.idempotency_key, amount_cents: c.amount_cents, currency: c.currency, method: c.method, status: c.status,
    customer: { name: c.customer_name, email: c.customer_email, document: c.customer_document }, description: c.description,
    pix_code: c.pix_code, provider_ref: c.provider_ref, provider_status: c.provider_status, error_message: c.error_message,
    created_at: c.created_at, updated_at: c.updated_at
  };
}

module.exports = { createChargeRouter, serializeCharge };
