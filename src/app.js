const express = require('express');
const path = require('path');
const { errorHandler } = require('./middlewares/errorHandler');
const { initDatabase } = require('./database/db');
const { getConfig } = require('./config/env');
const { ChargeRepository } = require('./modules/charges/chargeRepository');
const { FakeProvider } = require('./modules/provider/fakeProvider');
const { WebhookService } = require('./modules/webhooks/webhookService');
const { createChargeRouter } = require('./modules/charges/chargeRouter');
const { createProviderRouter } = require('./modules/provider/providerRouter');
const { createWebhookRouter } = require('./modules/webhooks/webhookRouter');
const { createSupportRouter } = require('./modules/support/supportRouter');
const { createLedgerRouter } = require('./modules/ledger/ledgerRouter');
const { createWithdrawalRouter } = require('./modules/withdrawals/withdrawalRouter');
const { WithdrawalRepository } = require('./modules/withdrawals/withdrawalRepository');

function createApp(overrides = {}) {
  require('dotenv').config();
  const config = getConfig({ ...process.env, ...overrides });
  const db = overrides.db ?? initDatabase(config.dbPath);

  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use(require('cors')());

  const repository = new ChargeRepository(db);
  const webhookService = new WebhookService({ db, config });

  const provider = new FakeProvider({ db, repository, timeoutMs: config.providerTimeoutMs });


  const withdrawalRepository = new WithdrawalRepository(db, { releaseDelayMs: config.balanceReleaseDelayMs });

  app.get('/health', (req, res) => {
    let dbOk = 'ok';
    try { db.prepare('SELECT 1').get(); } catch { dbOk = 'error'; }
    return res.json({ status: 'ok', message: 'AmploPay Payment Gateway (node:sqlite) is running', db: dbOk });
  });

  app.use('/charges', createChargeRouter({ repository, provider, webhookService, config }));
  app.use('/provider', createProviderRouter({ provider, repository, webhookService, config }));
  app.use('/', createWebhookRouter({ webhookService, db, config }));
  app.use('/support', createSupportRouter({ repository, provider, webhookService, db }));
  app.use('/', createLedgerRouter({ db, config }));
  app.use('/withdrawals', createWithdrawalRouter({ withdrawalRepository }));

  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir));
  app.use('/public', express.static(publicDir));
  app.get('/', (req, res) => res.sendFile(path.join(publicDir, 'checkout.html')));

  app.use(errorHandler);

  app.locals.db = db;
  app.locals.config = config;
  app.locals.repository = repository;
  app.locals.provider = provider;
  app.locals.webhookService = webhookService;
  app.locals.withdrawalRepository = withdrawalRepository;

  return app;
}

module.exports = { createApp };

