// Payment capture against a REAL Postgres.
//
// The Razorpay webhook and the browser's verify call routinely arrive within
// milliseconds of each other. Both see status CREATED. Without the CAS on
// `version`, both would write CAPTURED and both would publish PAYMENT_SUCCESS:
// booking-service would confirm twice. This proves exactly one event is recorded.
const crypto = require('crypto');
const { execSync } = require('child_process');
const path = require('path');
const { PostgreSqlContainer } = require('@testcontainers/postgresql');

// Same secrets as tests/setupEnv.js — the gateway reads them from config.
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;
const sign = (secret, body) => crypto.createHmac('sha256', secret).update(body).digest('hex');

let pg;
let svc;
let prisma;
let orderSeq = 0;

beforeAll(async () => {
     pg = await new PostgreSqlContainer('postgres:15-alpine').start();
     process.env.DATABASE_URL = pg.getConnectionUri();

     execSync('npx prisma migrate deploy', {
          cwd: path.join(__dirname, '../..'),
          env: { ...process.env },
          stdio: 'inherit',
     });

     jest.resetModules();
     prisma = require('../../src/config/prisma');
     svc = require('../../src/services/payment.service');
}, 120_000);

afterAll(async () => {
     await prisma?.$disconnect();
     await pg?.stop();
});

/** A fresh CREATED payment order, as createPaymentOrder would leave it. */
const createOrder = () => {
     orderSeq += 1;
     return prisma.paymentOrder.create({
          data: {
               bookingId: `bk_${orderSeq}`,
               userId: 'u1',
               amount: 2340.5,
               idempotencyKey: `idem_${orderSeq}`,
               gatewayOrderId: `order_${orderSeq}`,
          },
     });
};

const capturedWebhook = (order, gatewayPaymentId) => {
     const body = JSON.stringify({
          event: 'payment.captured',
          payload: { payment: { entity: { id: gatewayPaymentId, order_id: order.gatewayOrderId, amount: order.amount * 100 } } },
     });
     return { body: Buffer.from(body), signature: sign(WEBHOOK_SECRET, body) };
};

const successEvents = (order) =>
     prisma.outboxEvent.findMany({
          where: { topic: 'payment.success', eventKey: `payment-${order.id}` },
     });

describe('casUpdatePaymentOrder', () => {
     test('the first writer wins; a writer holding a stale version loses', async () => {
          const order = await createOrder();

          await expect(svc.casUpdatePaymentOrder(order.id, order.version, { status: 'CAPTURED' })).resolves.toBe(true);
          await expect(svc.casUpdatePaymentOrder(order.id, order.version, { status: 'FAILED' })).resolves.toBe(false);

          const fresh = await prisma.paymentOrder.findUnique({ where: { id: order.id } });
          expect(fresh.status).toBe('CAPTURED');
          expect(fresh.version).toBe(order.version + 1);
     });
});

describe('webhook and verify racing on the same payment', () => {
     test('exactly one PAYMENT_SUCCESS outbox row, whichever path wins', async () => {
          const order = await createOrder();
          const gatewayPaymentId = `pay_${order.id.slice(0, 8)}`;
          const hook = capturedWebhook(order, gatewayPaymentId);
          const verifySig = sign(KEY_SECRET, `${order.gatewayOrderId}|${gatewayPaymentId}`);

          const results = await Promise.allSettled([
               svc.handleWebhook(hook.body, hook.signature),
               svc.verifyAndCapturePayment(order.id, gatewayPaymentId, verifySig),
          ]);

          // Neither caller may fail: the loser reports "already captured", not an error.
          expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);

          const fresh = await prisma.paymentOrder.findUnique({ where: { id: order.id } });
          expect(fresh.status).toBe('CAPTURED');
          expect(await successEvents(order)).toHaveLength(1);
     });

     test('a redelivered webhook does not record a second event', async () => {
          const order = await createOrder();
          const hook = capturedWebhook(order, `pay_redeliver_${order.id.slice(0, 8)}`);

          await svc.handleWebhook(hook.body, hook.signature);
          const second = await svc.handleWebhook(hook.body, hook.signature);

          expect(second.status).toBe('already_processed');
          expect(await successEvents(order)).toHaveLength(1);
     });
});
