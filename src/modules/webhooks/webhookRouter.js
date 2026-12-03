const { Router } = require('express');
const { AppError } = require('../../middlewares/errorHandler');
const { producerSchema } = require('../charges/chargeSchemas');
const { setProducerConfig, getProducerConfig } = require('./producerConfig');

function createWebhookRouter({ webhookService, db, config }) {
  const router = Router();

  router.put('/producer', (req, res, next) => {
    try {
      const parsed = producerSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('url + secret válidos.', 422, 'VALIDATION_ERROR', parsed.error.issues);
      const saved = setProducerConfig(db, parsed.data);
      return res.json({ producer: saved });
    } catch (err) { next(err); }
  });

  router.get('/producer', (req, res) => res.json({ producer: getProducerConfig(db, config) }));

  router.get('/webhooks/deliveries', (req, res) => res.json({ deliveries: webhookService.listDeliveries() }));

  router.post('/webhooks/deliveries/:id/resend', async (req, res, next) => {
    try {
      const delivery = await webhookService.resend(req.params.id);
      if (!delivery) throw new AppError('Webhook não encontrado.', 404, 'WEBHOOK_NOT_FOUND');
      return res.json({ delivery });
    } catch (err) { next(err); }
  });

  return router;
}

module.exports = { createWebhookRouter };
