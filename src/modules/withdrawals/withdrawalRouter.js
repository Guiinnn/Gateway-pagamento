const { Router } = require('express');
const { AppError } = require('../../middlewares/errorHandler');
const { hashBody } = require('../../utils/crypto');
const { withdrawalSchema } = require('../charges/chargeSchemas');

function createWithdrawalRouter({ withdrawalRepository }) {
  const router = Router();

  router.get('/', (req, res, next) => {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
      return res.json({ withdrawals: withdrawalRepository.list(limit) });
    } catch (err) { next(err); }
  });

  router.post('/', (req, res, next) => {
    try {
      const idempotencyKey = req.get('Idempotency-Key');
      if (!idempotencyKey || !String(idempotencyKey).trim()) throw new AppError('Idempotency-Key obrigatório.', 400, 'IDEMPOTENCY_KEY_REQUIRED');

      const parsed = withdrawalSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Dados de saque inválidos.', 422, 'VALIDATION_ERROR', parsed.error.issues);

      const amountCents = parsed.data.amount_cents;
      // provider_action fica de fora do body_hash de propósito: a idempotência
      // considera só valor/moeda do saque, não a simulação do provedor.
      const bodyHash = hashBody({ amount_cents: amountCents, currency: parsed.data.currency });
      const available = withdrawalRepository.getBalanceCents();

      const { replayed, withdrawal } = withdrawalRepository.createWithReserve({
        idempotencyKey: String(idempotencyKey).trim(), bodyHash, amountCents, currency: parsed.data.currency
      }, available);

      // Replay idempotente devolve o estado já gravado, sem repetir a ação do provedor.
      if (replayed) return res.status(200).json({ replayed, withdrawal });

      let result;
      switch (parsed.data.provider_action) {
        case 'refuse':
          result = withdrawalRepository.refuse(withdrawal.id);
          break;
        case 'timeout':
          result = withdrawalRepository.markUnknown(withdrawal.id, 'Timeout simulado no provedor de saque');
          break;
        default:
          result = withdrawalRepository.complete(withdrawal.id);
      }

      return res.status(201).json({ replayed, withdrawal: result });
    } catch (err) { next(err); }
  });

  router.get('/:id', (req, res, next) => {
    try {
      const w = withdrawalRepository.findById(req.params.id);
      if (!w) throw new AppError('Saque não encontrado.', 404, 'WITHDRAWAL_NOT_FOUND');
      return res.json({ withdrawal: w });
    } catch (err) { next(err); }
  });

  router.post('/:id/reconcile', (req, res, next) => {
    try {
      const providerStatus = req.body?.provider_status || req.body?.status || 'COMPLETED';
      const result = withdrawalRepository.reconcile(req.params.id, providerStatus);
      return res.json(result);
    } catch (err) { next(err); }
  });

  return router;
}

module.exports = { createWithdrawalRouter };
