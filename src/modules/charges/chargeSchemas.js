const { z } = require('zod');

const createChargeSchema = z.object({
  amount_cents: z.number().int().positive(),
  currency: z.enum(['BRL']).default('BRL'),
  method: z.enum(['pix', 'card']),
  customer: z.object({
    name: z.string().trim().min(1).regex(/^[A-Za-zÀ-ÖØ-öø-ÿ\u00C0-\u024F\s]+$/u, 'Nome só pode conter letras e espaços.'),
    email: z.string().trim().email().refine((v) => /^[^\s@]+@[^\s@]+\.com$/i.test(v), 'E-mail exige @ e domínio .com.'),
    document: z.string().trim().min(1).max(18)
  }).passthrough(),
  description: z.string().trim().max(200).optional()
}).passthrough();

const simulateSchema = z.object({
  chargeId: z.string().min(1),
  action: z.enum(['pay_pix', 'pay_pix_silent', 'approve_card', 'decline_card', 'delay', 'timeout', 'error500'])
});

const providerEventSchema = z.object({
  id: z.string().min(1),
  type: z.string().optional(),
  event_type: z.string().optional(),
  chargeId: z.string().optional(),
  charge_id: z.string().optional(),
  provider_ref: z.string().optional(),
  amount_cents: z.number().int().optional(),
  status: z.string().optional()
}).passthrough();

const withdrawalSchema = z.object({
  amount_cents: z.number().int().positive(),
  currency: z.enum(['BRL']).default('BRL'),
  provider_action: z.enum(['ok', 'refuse', 'timeout']).default('ok')
}).passthrough();

const producerSchema = z.object({
  url: z.string().url(),
  secret: z.string().min(1).optional()
});

module.exports = { createChargeSchema, simulateSchema, providerEventSchema, withdrawalSchema, producerSchema };
