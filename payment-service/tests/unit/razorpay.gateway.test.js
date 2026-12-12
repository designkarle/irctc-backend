const crypto = require('crypto');
const RazorpayGateway = require('../../src/services/gateways/razorpay.gateway');

const KEY_SECRET = 'test_key_secret';
const WEBHOOK_SECRET = 'test_webhook_secret';
const sign = (secret, body) => crypto.createHmac('sha256', secret).update(body).digest('hex');

describe('RazorpayGateway signature verification', () => {
     const gateway = new RazorpayGateway('rzp_test_key', KEY_SECRET, WEBHOOK_SECRET);

     describe('verifyPaymentSignature', () => {
          test('accepts a correct signature', () => {
               const sig = sign(KEY_SECRET, 'order_1|pay_1');
               expect(gateway.verifyPaymentSignature('order_1', 'pay_1', sig)).toBe(true);
          });

          test('rejects a signature for a different payment', () => {
               const sig = sign(KEY_SECRET, 'order_1|pay_OTHER');
               expect(gateway.verifyPaymentSignature('order_1', 'pay_1', sig)).toBe(false);
          });

          test('rejects a signature made with the wrong secret', () => {
               const sig = sign('attacker_secret', 'order_1|pay_1');
               expect(gateway.verifyPaymentSignature('order_1', 'pay_1', sig)).toBe(false);
          });

          // Regression test for the RangeError bug: must REJECT, never THROW.
          test.each([
               ['short', 'abc'],
               ['empty', ''],
               ['non-hex', 'z'.repeat(64)],
               ['too long', 'a'.repeat(200)],
          ])('rejects a %s signature without throwing', (_, bad) => {
               expect(() => gateway.verifyPaymentSignature('order_1', 'pay_1', bad)).not.toThrow();
               expect(gateway.verifyPaymentSignature('order_1', 'pay_1', bad)).toBe(false);
          });
     });

     describe('verifyWebhookSignature', () => {
          const body = JSON.stringify({ event: 'payment.captured', payload: { amount: 100 } });

          test('accepts the exact raw body that was signed (string or Buffer)', () => {
               const sig = sign(WEBHOOK_SECRET, body);
               expect(gateway.verifyWebhookSignature(body, sig)).toBe(true);
               expect(gateway.verifyWebhookSignature(Buffer.from(body), sig)).toBe(true);
          });

          test('rejects a body that was modified after signing', () => {
               const sig = sign(WEBHOOK_SECRET, body);
               const tampered = body.replace('100', '1');
               expect(gateway.verifyWebhookSignature(tampered, sig)).toBe(false);
          });

          test('rejects a re-serialised body (why we use express.raw for webhooks)', () => {
               const sig = sign(WEBHOOK_SECRET, body);
               const reserialised = JSON.stringify(JSON.parse(body), null, 2);
               expect(gateway.verifyWebhookSignature(reserialised, sig)).toBe(false);
          });
     });
});