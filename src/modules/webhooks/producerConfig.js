function getProducerConfig(db, defaults) {
  const rows = db.prepare('SELECT key, value FROM producer_config').all();
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    url: map.url ?? defaults.defaultWebhookUrl,
    secret: map.secret ?? defaults.webhookSecret
  };
}

function setProducerConfig(db, { url, secret }) {
  db.prepare(`INSERT INTO producer_config (key, value) VALUES ('url', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(url);
  if (secret !== undefined) {
    db.prepare(`INSERT INTO producer_config (key, value) VALUES ('secret', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(secret);
  }
  return getProducerConfig(db, {});
}

module.exports = { getProducerConfig, setProducerConfig };
