const { createApp } = require('../src/app');

function buildApp(overrides = {}) {
  return createApp({
    dbPath: ':memory:',
    port: 3000, producerPort: 4000,
    webhookSecret: 'whsec_test',
    defaultWebhookUrl: 'http://127.0.0.1:1/hook',
    providerTimeoutMs: 300,
    webhookTimeoutMs: 400,
    webhookRetryDelaysMs: [1, 1, 1],
    balanceReleaseDelayMs: 0,
    feePercentBps: 400, feeFixedCents: 50,
    ...overrides
  });
}

function listen(app) { return new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); }); }

async function api(server, method, url, body, headers = {}) {
  const port = server.address().port;
  const resp = await fetch(`http://127.0.0.1:${port}${url}`, {
    method, headers: { 'Content-Type': 'application/json', ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const json = await resp.json().catch(() => null);
  return { status: resp.status, json };
}

function validCharge(overrides = {}) {
  return { amount_cents: 19700, currency: 'BRL', method: 'pix', customer: { name: 'Comprador Fictício', email: 'comprador@example.com', document: '529.982.247-25' }, ...overrides };
}

module.exports = { buildApp, listen, api, validCharge };
