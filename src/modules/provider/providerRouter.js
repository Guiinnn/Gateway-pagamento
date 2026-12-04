const { Router } = require('express');
const { AppError } = require('../../middlewares/errorHandler');
const { simulateSchema, providerEventSchema } = require('../charges/chargeSchemas');
const { CHARGE_STATES } = require('../charges/chargeStateMachine');
const { postSaleAndFee } = require('../ledger/ledger');
const { logEvent } = require('../support/eventLog');

function createProviderRouter({ provider, repository, webhookService, config }) {
  const router = Router();

  router.post('/simulate', async (req, res, next) => {
    try {
      const parsed = simulateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('chargeId + action válidos são obrigatórios.', 422, 'VALIDATION_ERROR', parsed.error.issues);

      const charge = repository.findById(parsed.data.chargeId);
      if (!charge) throw new AppError('Cobrança não encontrada.', 404, 'CHARGE_NOT_FOUND');

      const ACTION_METHOD = { pay_pix: 'pix', pay_pix_silent: 'pix', approve_card: 'card', decline_card: 'card' };
      const requiredMethod = ACTION_METHOD[parsed.data.action];
      if (requiredMethod && charge.method !== requiredMethod) {
        const nome = (m) => (m === 'pix' ? 'Pix' : 'Cartão');
        throw new AppError(`A ação ${parsed.data.action} só vale para cobranças ${nome(requiredMethod)}; esta cobrança é ${nome(charge.method)}.`, 422, 'ACTION_METHOD_MISMATCH');
      }

      const result = await provider.simulate(parsed.data.chargeId, parsed.data.action);
      let finalCharge = repository.findById(parsed.data.chargeId);

      if (result.outcome === 'CONFIRMED' || result.outcome === 'CONFIRMED_LATE') {
        if (finalCharge.status === CHARGE_STATES.PENDING) {
          finalCharge = repository.transition(finalCharge.id, CHARGE_STATES.PAID, {
            providerRef: result.provider_ref, providerStatus: 'CONFIRMED', eventType: 'provider.response',
            summary: 'Provedor confirmou pagamento', allowOnlyFromProviderCheck: true
          });
          postSaleAndFee(repository.db, finalCharge, { feePercentBps: config.feePercentBps, feeFixedCents: config.feeFixedCents, releaseDelayMs: config.balanceReleaseDelayMs });
          await webhookService.dispatch(finalCharge, 'payment.approved');
        }
      } else if (result.outcome === 'DECLINED') {
        if (finalCharge.status === CHARGE_STATES.PENDING) {
          finalCharge = repository.transition(finalCharge.id, CHARGE_STATES.DECLINED, {
            providerRef: result.provider_ref, providerStatus: 'DECLINED', eventType: 'provider.response',
            summary: 'Provedor recusou pagamento', allowOnlyFromProviderCheck: true
          });
          await webhookService.dispatch(finalCharge, 'payment.declined');
        }
      } else if (result.outcome === 'PROVIDER_CONFIRMED_GATEWAY_NOT_NOTIFIED') {
        // Caso A: provedor CONFIRMED, nenhum aviso ao gateway. Cobrança permanece PENDING; divergência visível; reconcile PENDING->PAID.
        if (finalCharge.status === CHARGE_STATES.PENDING) {
          repository.db.prepare("UPDATE charges SET provider_ref=?, provider_status='CONFIRMED', updated_at=? WHERE id=? AND status='PENDING'")
            .run(result.provider_ref ?? null, new Date().toISOString(), finalCharge.id);
          logEvent(repository.db, {
            entityType: 'charge', entityId: finalCharge.id, eventType: 'provider.silent', actor: 'fake-provider',
            fromStatus: finalCharge.status, toStatus: finalCharge.status,
            summary: 'Provedor confirmou no banco; gateway não avisado (Caso A); PENDING mantido; divergência PROVIDER_PAID_GATEWAY_NOT_PAID',
            metadata: { provider_ref: result.provider_ref ?? null, provider_status: 'CONFIRMED', no_gateway_notification: true }
          });
          finalCharge = repository.findById(finalCharge.id);
        }
      } else if (result.outcome === 'TIMEOUT' || result.outcome === 'ERROR_500') {
        // Timeout/500: resultado incerto -> UNKNOWN, nunca DECLINED.
        if (finalCharge.status === CHARGE_STATES.PENDING) {
          finalCharge = repository.transition(finalCharge.id, CHARGE_STATES.UNKNOWN, {
            providerRef: result.provider_ref, providerStatus: result.outcome, eventType: 'provider.response',
            summary: `Resultado incerto (${result.outcome}); não marcar como recusa; reconciliar`, allowOnlyFromProviderCheck: true
          });
        }
      }

      return res.json({ outcome: result.outcome, provider_ref: result.provider_ref, charge: repository.findById(parsed.data.chargeId) });
    } catch (err) { next(err); }
  });

  router.post('/events', async (req, res, next) => {
    try {
      const parsed = providerEventSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Evento do provedor inválido.', 422, 'VALIDATION_ERROR', parsed.error.issues);
      const result = await provider.applyProviderEvent(parsed.data);
      if (result.applied && !result.duplicate) {
        const charge = parsed.data.chargeId || parsed.data.charge_id ? repository.findById(parsed.data.chargeId || parsed.data.charge_id) : null;
        if (charge?.status === CHARGE_STATES.PAID) {
          postSaleAndFee(repository.db, charge, { feePercentBps: config.feePercentBps, feeFixedCents: config.feeFixedCents, releaseDelayMs: config.balanceReleaseDelayMs });
        }
      }
      return res.status(200).json({ received: true, ...result });
    } catch (err) { next(err); }
  });

  router.get('/transactions/:ref', (req, res) => {
    const tx = provider.getTransaction(req.params.ref);
    if (!tx) return res.status(404).json({ error: { code: 'PROVIDER_TX_NOT_FOUND', message: 'Transação não encontrada.' } });
    return res.json({ transaction: tx });
  });

  return router;
}

module.exports = { createProviderRouter };
