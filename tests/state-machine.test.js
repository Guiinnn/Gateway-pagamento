const test = require('node:test');
const assert = require('node:assert/strict');
const { CHARGE_STATES, ALLOWED_TRANSITIONS, canTransition, assertValidTransition } = require('../src/modules/charges/chargeStateMachine');

test('PLANO states + permitted transitions', () => {
  assert.deepEqual(Object.values(CHARGE_STATES).sort(), ['DECLINED','EXPIRED','FAILED','PAID','PENDING','UNKNOWN']);
  assert.equal(canTransition('PENDING','PAID'), true);
  assert.equal(canTransition('PENDING','DECLINED'), true);
  assert.equal(canTransition('PENDING','EXPIRED'), true);
  assert.equal(canTransition('PENDING','UNKNOWN'), true);
  assert.equal(canTransition('PENDING','FAILED'), true);
  assert.equal(canTransition('UNKNOWN','PAID'), true);
  assert.equal(canTransition('UNKNOWN','DECLINED'), true);
  assert.equal(canTransition('UNKNOWN','EXPIRED'), true);
  assert.equal(canTransition('UNKNOWN','FAILED'), true);
});

test('forbidden transitions', () => {
  assert.equal(canTransition('PAID','PENDING'), false);
  assert.equal(canTransition('DECLINED','PAID'), false);
  assert.equal(canTransition('UNKNOWN','PENDING'), false);
  assert.equal(canTransition('PAID','DECLINED'), false);
  assert.equal(canTransition('PAID','FAILED'), false);
  assert.equal(canTransition('DECLINED','PAID'), false);
  assert.equal(canTransition('DECLINED','FAILED'), false);
  assert.equal(canTransition('DECLINED','DECLINED'), false);
  assert.equal(canTransition('FAILED','PAID'), false);
  assert.equal(canTransition('FAILED','PENDING'), false);
  assert.equal(canTransition('FAILED','UNKNOWN'), false);
  assert.equal(canTransition('FAILED','DECLINED'), false);
  assert.throws(() => assertValidTransition('PAID','PENDING'));
  assert.throws(() => assertValidTransition('UNKNOWN','PENDING'));
  assert.throws(() => assertValidTransition('FAILED','PAID'));
});

test('FAILED é final e UNKNOWN só sai para PAID/DECLINED/EXPIRED/FAILED', () => {
  // FAILED não permite nenhuma saída (nem para si mesmo).
  assert.deepEqual([...ALLOWED_TRANSITIONS.FAILED], []);
  for (const target of Object.values(CHARGE_STATES)) {
    assert.equal(canTransition('FAILED', target), false);
    assert.throws(() => assertValidTransition('FAILED', target));
  }

  // UNKNOWN só muda por consulta/evento confiável do provedor.
  assert.deepEqual([...ALLOWED_TRANSITIONS.UNKNOWN].sort(), ['DECLINED', 'EXPIRED', 'FAILED', 'PAID']);
  for (const target of ['PAID', 'DECLINED', 'EXPIRED', 'FAILED']) {
    assert.equal(canTransition('UNKNOWN', target), true);
    assert.doesNotThrow(() => assertValidTransition('UNKNOWN', target));
  }
  for (const target of ['PENDING', 'UNKNOWN']) {
    assert.equal(canTransition('UNKNOWN', target), false);
    assert.throws(() => assertValidTransition('UNKNOWN', target));
  }
});
