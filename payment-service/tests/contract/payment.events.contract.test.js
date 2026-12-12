// PRODUCER side of the contract: what payment-service builds must match the
// shared schema in contracts/events.js. booking-service tests the consumer side.
//
// The builders are pure functions, but payment.service.js requires Prisma and
// Kafka at load time, so mock those away.
jest.mock('../../src/config/prisma', () => ({}));
jest.mock('../../src/config/kafka', () => ({}));

const { schemas } = require('../../../contracts/events');
const { paymentSuccessEvent, paymentFailedEvent } = require('../../src/services/payment.service');

// What actually goes over the wire: the payload AFTER JSON serialisation. This is
// exactly where a Prisma Decimal would turn into a string and break the contract.
const overTheWire = (payload) => JSON.parse(JSON.stringify(payload));

const paymentOrder = { id: 'po_1', bookingId: 'bk_1', amount: 2340.5 };

test('payment.success matches the contract', () => {
     const { topic, payload } = paymentSuccessEvent(paymentOrder, 'pay_1');
     expect(topic).toBe('payment.success');
     expect(() => schemas[topic].parse(overTheWire(payload))).not.toThrow();
});

test('payment.failed matches the contract', () => {
     const { topic, payload } = paymentFailedEvent(paymentOrder, 'card_declined');
     expect(topic).toBe('payment.failed');
     expect(() => schemas[topic].parse(overTheWire(payload))).not.toThrow();
});

// The bug this whole test exists for. If amount ever arrives as a string
// ("2340.50", what Prisma Decimal serialises to), the contract must reject it.
test('an amount serialised as a string breaks the contract', () => {
     const { topic, payload } = paymentSuccessEvent({ ...paymentOrder, amount: '2340.50' }, 'pay_1');
     expect(() => schemas[topic].parse(overTheWire(payload))).toThrow();
});
