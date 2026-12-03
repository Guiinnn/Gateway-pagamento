const { AppError } = require('../../middlewares/errorHandler');

const CHARGE_STATES = Object.freeze({
  PENDING: 'PENDING',
  PAID: 'PAID',
  DECLINED: 'DECLINED',
  EXPIRED: 'EXPIRED',
  UNKNOWN: 'UNKNOWN',
  FAILED: 'FAILED'
});

const TERMINAL_STATES = new Set([CHARGE_STATES.PAID, CHARGE_STATES.DECLINED, CHARGE_STATES.EXPIRED, CHARGE_STATES.FAILED]);

const ALLOWED_TRANSITIONS = Object.freeze({
  [CHARGE_STATES.PENDING]: new Set([CHARGE_STATES.PAID, CHARGE_STATES.DECLINED, CHARGE_STATES.EXPIRED, CHARGE_STATES.UNKNOWN, CHARGE_STATES.FAILED]),
  [CHARGE_STATES.UNKNOWN]: new Set([CHARGE_STATES.PAID, CHARGE_STATES.DECLINED, CHARGE_STATES.EXPIRED, CHARGE_STATES.FAILED]),
  [CHARGE_STATES.PAID]: new Set(),
  [CHARGE_STATES.DECLINED]: new Set(),
  [CHARGE_STATES.EXPIRED]: new Set(),
  [CHARGE_STATES.FAILED]: new Set()
});

function canTransition(fromStatus, toStatus) {
  return Boolean(ALLOWED_TRANSITIONS[fromStatus]?.has(toStatus));
}

function assertValidTransition(fromStatus, toStatus) {
  if (!ALLOWED_TRANSITIONS[fromStatus] || !ALLOWED_TRANSITIONS[toStatus]) {
    throw new AppError(`Estado inválido: ${fromStatus} -> ${toStatus}`, 400, 'INVALID_CHARGE_STATE');
  }
  if (fromStatus === toStatus) {
    throw new AppError(`Transição redundante: ${fromStatus}`, 409, 'INVALID_STATE_TRANSITION');
  }
  if (TERMINAL_STATES.has(fromStatus)) {
    throw new AppError(`Estado final nunca muda: ${fromStatus}`, 409, 'INVALID_STATE_TRANSITION');
  }
  if (!canTransition(fromStatus, toStatus)) {
    throw new AppError(`Transição proibida: ${fromStatus} -> ${toStatus}`, 409, 'INVALID_STATE_TRANSITION', { fromStatus, toStatus });
  }
}

module.exports = { CHARGE_STATES, TERMINAL_STATES, ALLOWED_TRANSITIONS, canTransition, assertValidTransition };
