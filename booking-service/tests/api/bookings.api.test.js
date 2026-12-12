// API tests: the HTTP layer of booking-service — routing, middleware, validation,
// status codes. Supertest sends real HTTP requests to the Express app IN MEMORY
// (no port). The app/server split means createApp() boots no Kafka, no jobs.
jest.mock('../../src/config/redis', () => ({ RedisClient: { getInstance: jest.fn(), isReady: () => true } }));
jest.mock('../../src/services/booking.service', () => ({
     createBooking: jest.fn().mockResolvedValue({ bookingId: 'bk1', status: 'SEATS_HELD' }),
}));

const request = require('supertest');
const { createApp } = require('../../src/app');
const bookingService = require('../../src/services/booking.service');

const app = createApp();
const valid = {
     scheduleId: 'sch1',
     seatIds: ['S1', 'S2'],
     passengers: [{ name: 'Asha', age: 30, gender: 'FEMALE' }, { name: 'Ravi', age: 32, gender: 'MALE' }],
     idempotencyKey: 'idem-key-0001',
};

describe('POST /bookings', () => {
     beforeEach(() => jest.clearAllMocks());

     test('401 when the request did not come through the gateway (no x-user-id)', async () => {
          await request(app).post('/bookings').send(valid).expect(401);
          expect(bookingService.createBooking).not.toHaveBeenCalled();
     });

     test('400 with a clear message for duplicate seats', async () => {
          const res = await request(app).post('/bookings').set('x-user-id', 'u1')
               .send({ ...valid, seatIds: ['S1', 'S1'] }).expect(400);
          expect(res.body.error).toBe('VALIDATION_ERROR');
          expect(res.body.message).toMatch(/unique/);
          expect(bookingService.createBooking).not.toHaveBeenCalled();
     });

     test('400 (not 500) for malformed JSON', async () => {
          const res = await request(app).post('/bookings').set('x-user-id', 'u1')
               .set('Content-Type', 'application/json').send('{"scheduleId":').expect(400);
          expect(res.body.error).toBe('BAD_REQUEST');
     });

     test('201 for a valid booking, and passes the user from the gateway header', async () => {
          const res = await request(app).post('/bookings').set('x-user-id', 'u1').send(valid).expect(201);
          expect(res.body.data).toEqual({ bookingId: 'bk1', status: 'SEATS_HELD' });
          expect(bookingService.createBooking).toHaveBeenCalledWith(
               'u1', 'sch1', ['S1', 'S2'], expect.any(Array), 'idem-key-0001',
               undefined, undefined, undefined, undefined
          );
     });

     test('every response carries a correlation id', async () => {
          const res = await request(app).get('/livez').expect(200);
          expect(res.headers['x-request-id']).toBeDefined();
     });
});
