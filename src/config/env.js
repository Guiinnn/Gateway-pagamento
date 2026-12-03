function nowIso() { return new Date().toISOString(); }
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function parseRetryDelays(raw) {
  if (!raw) return [2000, 4000, 8000];
  const list = String(raw).split(',').map((v) => Number(v.trim())).filter((n) => Number.isFinite(n) && n >= 0);
  return list.length ? list : [2000, 4000, 8000];
}
function num(v, fallback) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }

function getConfig(env = process.env) {
  const port = num(env.port ?? env.PORT, 3000);
  const producerPort = num(env.producerPort ?? env.PRODUCER_PORT, 4000);
  return {
    port,
    producerPort,
    dbPath: env.dbPath ?? env.DB_PATH ?? './data/amplopay.db',
    defaultWebhookUrl: env.defaultWebhookUrl ?? env.DEFAULT_WEBHOOK_URL ?? `http://localhost:${producerPort}/hook`,
    webhookSecret: env.webhookSecret ?? env.WEBHOOK_SECRET ?? 'whsec_ficticio_amplopay_local_dev',
    providerSecret: env.providerSecret ?? env.PROVIDER_SECRET ?? 'prov_secret_ficticio_local_dev',
    providerTimeoutMs: num(env.providerTimeoutMs ?? env.PROVIDER_TIMEOUT_MS, 6000),
    webhookTimeoutMs: num(env.webhookTimeoutMs ?? env.WEBHOOK_TIMEOUT_MS, 5000),
    webhookRetryDelaysMs: env.webhookRetryDelaysMs ?? parseRetryDelays(env.WEBHOOK_RETRY_DELAYS_MS),
    balanceReleaseDelayMs: num(env.balanceReleaseDelayMs ?? env.BALANCE_RELEASE_DELAY_MS, 60000),
    feePercentBps: num(env.feePercentBps ?? env.FEE_PERCENT_BPS, 400),
    feeFixedCents: num(env.feeFixedCents ?? env.FEE_FIXED_CENTS, 50),
    currency: env.currency ?? env.CURRENCY ?? 'BRL'
  };
}

module.exports = { nowIso, sleep, getConfig, parseRetryDelays };
