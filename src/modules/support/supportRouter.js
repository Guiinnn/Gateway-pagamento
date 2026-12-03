const { Router } = require('express');
const { AppError } = require('../../middlewares/errorHandler');
const { getEvents } = require('../support/eventLog');

function createSupportRouter({ repository, provider, webhookService, db }) {
  const router = Router();

  router.get('/:id', (req, res, next) => {
    try {
      const id = req.params.id;
      const charge = repository.findById(id);
      if (charge) {
        const events = getEvents(db, 'charge', id);
        const webhooks = webhookService.listDeliveries().filter((w) => w.charge_id === id);
        const providerRef = charge.provider_ref;
        const providerTx = providerRef ? provider.getTransaction(providerRef) : null;

        const ledger = db.prepare('SELECT * FROM ledger_entries WHERE charge_id = ? ORDER BY id ASC').all(id);

        const timeline = [...events, ...webhooks.flatMap((w) => w.attempts.map((a) => ({
          id: `att_${a.id}`, entity_type: 'webhook', entity_id: w.id, event_type: `webhook.attempt.${a.outcome}`,
          summary: `Webhook ${w.event_type} tentativa ${a.attempt_number}/${w.max_attempts} HTTP ${a.http_status ?? '—'} ${a.outcome}`,
          created_at: a.created_at, metadata: { event_id: w.event_id, redirect_location: a.redirect_location, trigger_type: a.trigger_type }
        })))].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));

        const divergences = [];
        if (providerTx) {
          if (providerTx.status === 'CONFIRMED' && charge.status !== 'PAID') divergences.push({ type: 'PROVIDER_PAID_GATEWAY_NOT_PAID', message: `Provedor CONFIRMED, gateway ${charge.status}.` });
          if ((providerTx.status === 'DECLINED' || providerTx.status === 'ERROR_500') && charge.status === 'PENDING') divergences.push({ type: 'PROVIDER_FAILED_GATEWAY_PENDING', message: `Provedor ${providerTx.status}, gateway PENDING.` });
          if (providerTx.amount_cents !== charge.amount_cents) divergences.push({ type: 'AMOUNT_MISMATCH', message: 'Valor diverge.' });
        } else {
          divergences.push({ type: 'MISSING_PROVIDER_TX', message: 'Sem transação no provedor.' });
        }

        return res.json({ charge, provider: providerTx, webhooks, ledger, events, timeline, divergences, is_uncertain: charge.status === 'UNKNOWN' });
      }

      const withdrawal = db.prepare('SELECT * FROM withdrawals WHERE id = ?').get(id);
      if (!withdrawal) throw new AppError('Cobrança ou saque não encontrado.', 404, 'ENTITY_NOT_FOUND');

      const ledger = db.prepare('SELECT * FROM ledger_entries WHERE withdrawal_id = ? ORDER BY id ASC').all(id);
      const events = getEvents(db, 'withdrawal', id);
      const timeline = [...events].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));

      const hasReserve = ledger.some((e) => e.type === 'WITHDRAWAL_RESERVE');
      const hasRelease = ledger.some((e) => e.type === 'WITHDRAWAL_RELEASED');

      const divergences = [];
      if (withdrawal.status === 'UNKNOWN' && hasReserve) {
        divergences.push({ type: 'WITHDRAWAL_UNKNOWN_RESERVE_HELD', message: 'Saque UNKNOWN com reserva mantida; reconciliar com o provedor.' });
      }
      if (withdrawal.status === 'REFUSED' && !hasRelease) {
        divergences.push({ type: 'REFUSED_WITHOUT_RELEASE', message: 'Saque REFUSED sem lançamento WITHDRAWAL_RELEASED.' });
      }
      if (withdrawal.status === 'PROCESSING') {
        divergences.push({ type: 'WITHDRAWAL_STUCK_PROCESSING', message: 'Saque PROCESSING parado; verificar provedor.' });
      }

      return res.json({
        type: 'withdrawal',
        withdrawal,
        ledger,
        events,
        timeline,
        divergences,
        is_uncertain: withdrawal.status === 'UNKNOWN'
      });
    } catch (err) { next(err); }
  });

  return router;
}

module.exports = { createSupportRouter };
