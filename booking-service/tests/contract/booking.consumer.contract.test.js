// CONSUMER side of the contract: booking-service must correctly handle any message
// that matches contracts/events.js. payment-service and admin-service test the
// producer side against the same schemas.
//
// Every example below is first parsed by the shared schema, so if the contract
// changes these fixtures fail loudly instead of silently drifting from reality.
jest.mock('../../src/config/redis', () => ({ RedisClient: { getInstance: jest.fn() } }));
jest.mock('../../src/config/kafka', () => ({}));
jest.mock('../../src/config/prisma', () => ({
     booking: { findUnique: jest.fn() },
     sagaLog: { create: jest.fn(), update: jest.fn() },
     $transaction: jest.fn(),
}));
jest.mock('../../src/services/paymentClient', () => ({
     paymentClient: { initiateRefund: jest.fn() },
     extractError: (err) => ({ message: err.message }),
}));
jest.mock('../../src/services/userClient', () => ({
     userClient: { getUserById: jest.fn().mockResolvedValue({ email: 'asha@example.com', firstName: 'Asha' }) },
}));

const { schemas } = require('../../../contracts/events');
const prisma = require('../../src/config/prisma');
const { paymentClient } = require('../../src/services/paymentClient');
const bookingService = require('../../src/services/booking.service');
const { handleMessage } = require('../../src/kafka/consumer/booking.consumer');

/** A message exactly as it arrives: validated against the contract, then JSON round-tripped. */
const contractMessage = (topic, payload) => JSON.parse(JSON.stringify(schemas[topic].parse(payload)));

const paymentSuccess = contractMessage('payment.success', {
     paymentOrderId: 'po_1',
     bookingId: 'bk_1',
     gatewayPaymentId: 'pay_1',
     amount: 2340.5,
     capturedAt: new Date().toISOString(),
});

beforeEach(() => jest.clearAllMocks());

describe('booking.consumer routes contract-shaped messages', () => {
     test('payment.success → handlePaymentSuccess(paymentOrderId, gatewayPaymentId, amount)', async () => {
          const spy = jest.spyOn(bookingService, 'handlePaymentSuccess').mockResolvedValue();

          await handleMessage({ topic: 'payment.success', parsedValue: paymentSuccess });

          expect(spy).toHaveBeenCalledWith('po_1', 'pay_1', 2340.5);
          spy.mockRestore();
     });

     test('payment.failed → handlePaymentFailure(paymentOrderId, reason)', async () => {
          const spy = jest.spyOn(bookingService, 'handlePaymentFailure').mockResolvedValue();
          const msg = contractMessage('payment.failed', {
               paymentOrderId: 'po_1', bookingId: 'bk_1', reason: 'card_declined', failedAt: new Date().toISOString(),
          });

          await handleMessage({ topic: 'payment.failed', parsedValue: msg });

          expect(spy).toHaveBeenCalledWith('po_1', 'card_declined');
          spy.mockRestore();
     });

     // Regression: admin sends the schedule row under `data`, so the id is data.id.
     // The consumer used to read data.scheduleId and always got undefined.
     test('schedule.cancelled → handleScheduleCancelled(the schedule id from data.id)', async () => {
          const spy = jest.spyOn(bookingService, 'handleScheduleCancelled').mockResolvedValue();
          const msg = contractMessage('admin.schedule-cancelled', {
               eventType: 'SCHEDULE_CANCELLED',
               data: { id: 'sch_9', trainId: 'tr_1', status: 'CANCELLED', departureDate: '2026-12-20T00:00:00.000Z' },
               timestamp: new Date().toISOString(),
          });

          await handleMessage({ topic: 'admin.schedule-cancelled', parsedValue: msg });

          expect(spy).toHaveBeenCalledWith('sch_9');
          spy.mockRestore();
     });
});

describe('handlePaymentSuccess uses the amount from the contract', () => {
     // The money path: the booking already expired, so the captured payment must be
     // refunded — for the amount the gateway actually captured (from the event),
     // not the booking's own totalAmount.
     test('refunds a late payment for exactly the captured amount', async () => {
          prisma.booking.findUnique.mockResolvedValue({
               id: 'bk_1',
               userId: 'u1',
               scheduleId: 'sch_1',
               status: 'EXPIRED',
               paymentOrderId: 'po_1',
               totalAmount: 9999,
               seats: [],
               passengers: [],
          });
          prisma.sagaLog.create.mockResolvedValue({ id: 'saga_1' });
          prisma.$transaction.mockImplementation((fn) => fn({
               sagaLog: { update: jest.fn() },
               outboxEvent: { create: jest.fn() },
          }));
          paymentClient.initiateRefund.mockResolvedValue({ refundId: 'rf_1' });

          await handleMessage({ topic: 'payment.success', parsedValue: paymentSuccess });

          expect(paymentClient.initiateRefund).toHaveBeenCalledWith(
               'po_1',
               2340.5,                         // from the event, not totalAmount (9999)
               'late_payment_after_expired',
               'bk_1-late-payment-refund'
          );
     });
});
