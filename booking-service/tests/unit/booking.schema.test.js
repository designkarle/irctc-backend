// The Zod schemas from Episode 2 are pure functions: input in, pass/fail out.
// The cheapest, fastest tests in the whole suite.
const {
     createBookingSchema,
     listBookingsQuerySchema,
     verifyPaymentSchema,
} = require('../../src/validators/booking.schema');

const passenger = (name) => ({ name, age: 30, gender: 'MALE' });

const validBooking = {
     scheduleId: 'sch1',
     seatIds: ['S1', 'S2'],
     passengers: [passenger('Asha'), passenger('Ravi')],
     idempotencyKey: 'idem-key-0001',
};

describe('createBookingSchema', () => {
     test('accepts a valid booking', () => {
          expect(createBookingSchema.safeParse(validBooking).success).toBe(true);
     });

     test('accepts a valid segment booking (fromSeq < toSeq)', () => {
          const r = createBookingSchema.safeParse({ ...validBooking, fromSeq: 2, toSeq: 5 });
          expect(r.success).toBe(true);
     });

     test('coerces age sent as a string by the form', () => {
          const r = createBookingSchema.safeParse({
               ...validBooking,
               seatIds: ['S1'],
               passengers: [{ name: 'Asha', age: '30', gender: 'FEMALE' }],
          });
          expect(r.success).toBe(true);
          expect(r.data.passengers[0].age).toBe(30);
     });

     // Every one of these used to reach business logic. Now each is a clean 400.
     test.each([
          ['duplicate seats', { seatIds: ['S1', 'S1'] }],
          ['7 seats (max 6 per PNR)', {
               seatIds: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'],
               passengers: Array.from({ length: 7 }, (_, i) => passenger(`P${i}`)),
          }],
          ['seat/passenger count mismatch', { seatIds: ['S1', 'S2', 'S3'] }],
          ['fromSeq without toSeq', { fromSeq: 2 }],
          ['fromSeq after toSeq', { fromSeq: 5, toSeq: 2 }],
          ['short idempotency key', { idempotencyKey: 'abc' }],
          ['unknown gender', { passengers: [passenger('A'), { name: 'B', age: 30, gender: 'X' }] }],
          ['empty seat list', { seatIds: [], passengers: [] }],
     ])('rejects %s', (_, override) => {
          expect(createBookingSchema.safeParse({ ...validBooking, ...override }).success).toBe(false);
     });
});

describe('listBookingsQuerySchema', () => {
     test('applies defaults', () => {
          expect(listBookingsQuerySchema.parse({})).toEqual({ page: 1, limit: 10 });
     });

     test('caps limit at 50 (an uncapped limit is a free DoS)', () => {
          expect(listBookingsQuerySchema.safeParse({ limit: '1000000' }).success).toBe(false);
     });
});

describe('verifyPaymentSchema', () => {
     test('requires both payment id and signature', () => {
          expect(verifyPaymentSchema.safeParse({ razorpayPaymentId: 'pay_1' }).success).toBe(false);
          expect(verifyPaymentSchema.safeParse({ razorpayPaymentId: 'pay_1', razorpaySignature: 'sig' }).success).toBe(true);
     });
});
