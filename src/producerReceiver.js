const express = require('express');
const { verifyHmac } = require('./utils/crypto');
const { nowIso } = require('./config/env');

function createProducerReceiver({ db, config }) {
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use(require('cors')());

  const modes = ['on', 'off', 'redirect301', 'slow', 'error500'];

  function getMode() {
    const row = db.prepare("SELECT value FROM producer_config WHERE key='receiver_mode'").get();
    return row?.value ?? 'on';
  }
  function getSetting(key, fallback) {
    const row = db.prepare('SELECT value FROM producer_config WHERE key = ?').get(key);
    return row?.value ?? fallback;
  }
  function setSetting(key, value) {
    db.prepare(`INSERT INTO producer_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(key, String(value));
  }

  app.get('/', (req, res) => res.send(`Produtor (receptor) AmploPay · modo=${getMode()} · POST /hook · POST /admin/mode`));

  app.post('/hook', async (req, res) => {
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
    const signature = req.get('X-Signature') || '';

    // segredo do produtor (config producer_config secret ou env)
    const secret = getSetting('secret', config.webhookSecret);
    const signatureValid = verifyHmac(rawBody, signature, secret);

    const payload = req.body || {};
    const eventId = payload.event_id || payload.id || `pev_${Date.now()}`;

    // assinatura inválida rejeitada ANTES de dedupe/qualquer efeito
    if (!signatureValid) return res.status(401).json({ received: false, error: { code: 'INVALID_SIGNATURE', message: 'X-Signature inválida.' } });

    // dedupe (evento já visto com assinatura válida)
    const already = db.prepare('SELECT event_id FROM producer_received_events WHERE event_id = ?').get(eventId);
    if (already) return res.status(200).json({ received: true, duplicate: true });

    db.prepare(`INSERT INTO producer_received_events (event_id, event_type, charge_id, signature_valid, payload, received_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(eventId, payload.event_type || null, payload.charge_id || null, signatureValid ? 1 : 0, JSON.stringify(payload), nowIso());

    const mode = getMode();
    if (mode === 'off') return res.status(500).json({ received: false, mode });
    if (mode === 'error500') return res.status(500).json({ received: false, mode });
    if (mode === 'slow') await new Promise((r) => setTimeout(r, Number(getSetting('slow_delay_ms', '6000'))));
    if (mode === 'redirect301') return res.redirect(301, getSetting('redirect_target', 'https://duda.example/webhook'));

    return res.status(200).json({ received: true });
  });

  app.post('/admin/mode', (req, res) => {
    const { mode } = req.body || {};
    if (!modes.includes(mode)) return res.status(400).json({ error: `mode deve ser um de: ${modes.join(', ')}` });
    setSetting('receiver_mode', mode);
    if (req.body?.redirect_target) setSetting('redirect_target', req.body.redirect_target);
    if (req.body?.slow_delay_ms !== undefined) setSetting('slow_delay_ms', req.body.slow_delay_ms);
    return res.json({ mode: getMode(), redirect_target: getSetting('redirect_target', 'https://duda.example/webhook') });
  });

  app.get('/admin/mode', (req, res) => res.json({ mode: getMode(), redirect_target: getSetting('redirect_target', 'https://duda.example/webhook') }));

  return app;
}

module.exports = { createProducerReceiver };
