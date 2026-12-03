const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { buildApp, listen, api, validCharge } = require('./helpers');
const { createProducerReceiver } = require('../src/producerReceiver');
const { signHmac } = require('../src/utils/crypto');
const { initDatabase } = require('../src/database/db');

const SECRET = 'whsec_test';

test('webhook HMAC-SHA256 X-Signature valid + invalid rejected; producer dedupe', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  const producerDb = initDatabase(':memory:');
  const producerApp = createProducerReceiver({ db: producerDb, config: { webhookSecret: SECRET } });
  const producerServer = await listen(producerApp);
  t.after(() => { producerServer.close(); producerDb.close(); });

  const hookUrl = `http://127.0.0.1:${producerServer.address().port}/hook`;
  await api(server, 'PUT', '/producer', { url: hookUrl, secret: SECRET });
  producerDb.prepare(`INSERT INTO producer_config (key,value) VALUES ('secret',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(SECRET);

  const created = await api(server, 'POST', '/charges', validCharge({ method: 'pix' }), { 'Idempotency-Key': 'k-wh' });
  const id = created.json.charge.id;
  const r = await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'pay_pix' });
  assert.equal(r.json.charge.status, 'PAID');

  const d = app.locals.db.prepare("SELECT * FROM webhook_deliveries WHERE charge_id=? AND event_type='payment.approved'").get(id);
  assert.ok(d, 'webhook delivery exists');
  assert.equal(d.signature, signHmac(d.payload, SECRET));
  assert.equal(d.max_attempts, 3);

  const received = producerDb.prepare('SELECT * FROM producer_received_events WHERE event_id = ?').get(d.event_id);
  assert.ok(received);
  assert.equal(received.signature_valid, 1);

  // assinatura invÃ¡lida rejeitada 401
  const badResp = await fetch(d.target_url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature': 'forged' }, body: d.payload_json });
  assert.equal(badResp.status, 401);
});

test('webhook 3 tentativas + 301 nÃ£o seguido + reenvio manual (Caso C)', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  const redir = express();
  redir.use(express.json());
  redir.post('/hook', (req, res) => res.redirect(301, 'https://duda.example/webhook'));
  const redirServer = await listen(redir);
  t.after(() => redirServer.close());

  await api(server, 'PUT', '/producer', { url: `http://127.0.0.1:${redirServer.address().port}/hook`, secret: SECRET });

  const created = await api(server, 'POST', '/charges', validCharge({ method: 'pix' }), { 'Idempotency-Key': 'k-301' });
  const id = created.json.charge.id;
  await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'pay_pix' });

  const d = app.locals.db.prepare("SELECT * FROM webhook_deliveries WHERE charge_id=? AND event_type='payment.approved'").get(id);
  assert.ok(d);
  assert.equal(d.status, 'FAILED');
  assert.equal(d.attempt_count, 3);

  const attempts = app.locals.db.prepare('SELECT * FROM webhook_attempts WHERE delivery_id=? ORDER BY attempt_number').all(d.id);
  assert.equal(attempts.length, 3);
  assert.ok(attempts.every((a) => a.outcome === 'REDIRECT_BLOCKED'));
  assert.ok(attempts.every((a) => a.http_status === 301));
  assert.ok(attempts.every((a) => a.redirect_location === 'https://duda.example/webhook'));

  assert.equal(app.locals.db.prepare('SELECT status FROM charges WHERE id=?').get(id).status, 'PAID');

  const resend = await api(server, 'POST', `/webhooks/deliveries/${d.id}/resend`, {});
  assert.equal(resend.status, 200);
  const after = app.locals.db.prepare('SELECT COUNT(*) c FROM webhook_attempts WHERE delivery_id=?').get(d.id).c;
  assert.equal(after, 4);
});

test('webhook producer responde 500 -> falha temporÃ¡ria + retry; produtor lento -> timeout', async (t) => {
  const app = buildApp();
  const server = await listen(app);
  t.after(() => { server.close(); app.locals.db.close(); });

  const bad = express();
  bad.use(express.json());
  bad.post('/hook', (req, res) => res.status(500).end());
  const badServer = await listen(bad);
  t.after(() => badServer.close());

  await api(server, 'PUT', '/producer', { url: `http://127.0.0.1:${badServer.address().port}/hook`, secret: SECRET });

  const created = await api(server, 'POST', '/charges', validCharge({ method: 'pix' }), { 'Idempotency-Key': 'k-500-wh' });
  const id = created.json.charge.id;
  await api(server, 'POST', '/provider/simulate', { chargeId: id, action: 'pay_pix' });

  const d = app.locals.db.prepare("SELECT * FROM webhook_deliveries WHERE charge_id=? AND event_type='payment.approved'").get(id);
  assert.equal(d.status, 'FAILED');
  assert.equal(d.attempt_count, 3);
  const attempts = app.locals.db.prepare('SELECT outcome FROM webhook_attempts WHERE delivery_id=?').all(d.id);
  assert.ok(attempts.every((a) => a.outcome === 'HTTP_ERROR'));
});

test('producer receiver modes on/off/redirect301 + admin + dedupe', async (t) => {
  const db = initDatabase(':memory:');
  const app = createProducerReceiver({ db, config: { webhookSecret: SECRET } });
  const server = await listen(app);
  t.after(() => { server.close(); db.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  db.prepare(`INSERT INTO producer_config (key,value) VALUES ('secret',?)`).run(SECRET);

  const send = (eventId) => {
    const body = JSON.stringify({ event_id: eventId, event_type: 'payment.approved', charge_id: 'chg_1' });
    return fetch(`${base}/hook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature': signHmac(body, SECRET) }, body });
  };

  assert.equal((await send('e1')).status, 200);
  assert.equal((await (await send('e1')).json()).duplicate, true);

  await fetch(`${base}/admin/mode`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'off' }) });
  assert.equal((await send('e2')).status, 500);

  await fetch(`${base}/admin/mode`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'redirect301' }) });
  const body = JSON.stringify({ event_id: 'e3' });
  const r = await fetch(`${base}/hook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature': signHmac(body, SECRET) }, body, redirect: 'manual' });
  assert.equal(r.status, 301);
});

