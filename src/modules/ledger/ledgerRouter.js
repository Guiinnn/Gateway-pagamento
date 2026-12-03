const { Router } = require('express');
const { getBalance, getLedger } = require('./ledger');

function createLedgerRouter({ db, config }) {
  const router = Router();

  router.get('/balance', (req, res) => res.json(getBalance(db, { releaseDelayMs: config.balanceReleaseDelayMs })));
  router.get('/ledger', (req, res) => res.json({ ledger: getLedger(db) }));

  router.get('/reconciliation', (req, res) => {
    const charges = db.prepare('SELECT * FROM charges').all();
    const providerTxs = db.prepare('SELECT * FROM provider_transactions').all();
    const providerByCharge = new Map(providerTxs.map((t) => [t.charge_id, t]));
    const divergences = [];

    for (const c of charges) {
      const tx = providerByCharge.get(c.id);
      if (!tx) divergences.push({ charge_id: c.id, type: 'GATEWAY_WITHOUT_PROVIDER', message: 'No gateway, ausente no provedor.' });
      else {
        if (tx.status === 'CONFIRMED' && c.status !== 'PAID') divergences.push({ charge_id: c.id, type: 'PROVIDER_PAID_GATEWAY_NOT_PAID', message: `Provedor CONFIRMED, gateway ${c.status}.` });
        if ((tx.status === 'DECLINED' || tx.status === 'ERROR_500') && c.status === 'PENDING') divergences.push({ charge_id: c.id, type: 'PROVIDER_FAILED_GATEWAY_PENDING', message: `Provedor ${tx.status}, gateway PENDING.` });
        if (tx.amount_cents !== c.amount_cents) divergences.push({ charge_id: c.id, type: 'AMOUNT_MISMATCH', message: 'Valor divergente.' });
      }
    }
    const gatewayIds = new Set(charges.map((c) => c.id));
    for (const tx of providerTxs) if (!gatewayIds.has(tx.charge_id)) divergences.push({ charge_id: tx.charge_id, type: 'PROVIDER_WITHOUT_GATEWAY', message: 'Provedor sem cobrança no gateway.' });

    return res.json({ generated_at: new Date().toISOString(), gateway_charges: charges.length, provider_transactions: providerTxs.length, divergences });
  });

  return router;
}

module.exports = { createLedgerRouter };
