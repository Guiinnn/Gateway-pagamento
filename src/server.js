const { createApp } = require('./app');
const { initDatabase } = require('./database/db');
const { getConfig } = require('./config/env');

const config = getConfig();
const db = initDatabase(config.dbPath);
const app = createApp({ ...config, db });

const gatewayServer = app.listen(config.port, () => {
  console.log(`AmploPay Payment Gateway (node:sqlite) em http://localhost:${config.port}`);
  console.log(`  Checkout:   http://localhost:${config.port}/public/checkout.html`);
  console.log(`  Produtor:   http://localhost:${config.port}/public/producer.html`);
  console.log(`  Suporte:    http://localhost:${config.port}/public/support.html`);
  console.log(`  Provedor:   http://localhost:${config.port}/public/provider.html`);
  console.log(`  Banco SQLite: ${config.dbPath}`);
});

// Receptor local do produtor (porta 4000)
const producerApp = require('./producerReceiver').createProducerReceiver({ db, config });
const producerServer = producerApp.listen(config.producerPort, () => {
  console.log(`Receptor do produtor em http://localhost:${config.producerPort} (POST /hook, POST /admin/mode)`);
});

function shutdown() {
  gatewayServer.close();
  producerServer.close();
  try { db.close(); } catch (_) {}
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = { app, producerApp, db };
