// End-to-end: the real system, every service running, driven like a user would.
//
//   search → book → pay (webhook) → CONFIRMED
//
// Prerequisites: the full stack is up, and `npm run seed` has run (seed.env).
// Razorpay is simulated at its boundary: its webhook is just an HTTP POST with an
// HMAC signature, and in a test environment we know the test webhook secret.
const axios = require('axios');
const crypto = require('crypto');

const API = process.env.E2E_API_URL || 'http://localhost:4000/api';
const WEBHOOK_SECRET = process.env.E2E_RAZORPAY_WEBHOOK_SECRET; // test-mode secret only
const http = axios.create({ baseURL: API, validateStatus: () => true });

// Poll until a condition is true, with a timeout. NEVER a fixed sleep: too short
// on a slow CI machine (flaky), too long on a fast one (wasted minutes).
const eventually = async (fn, { timeoutMs = 30000, everyMs = 1000 } = {}) => {
     const end = Date.now() + timeoutMs;
     for (;;) {
          const result = await fn();
          if (result) return result;
          if (Date.now() > end) throw new Error('condition not met in time');
          await new Promise((r) => setTimeout(r, everyMs));
     }
};

beforeAll(() => {
     for (const name of ['E2E_RAZORPAY_WEBHOOK_SECRET', 'E2E_USER_EMAIL', 'E2E_USER_PASSWORD', 'E2E_SCHEDULE_ID']) {
          if (!process.env[name]) throw new Error(`${name} is not set — copy .env.example to .env and run \`npm run seed\``);
     }
});

test('search → book → pay (webhook) → CONFIRMED', async () => {
     // 1. Log in as the seeded e2e user, keep the cookies.
     const login = await http.post('/users/auth/login', {
          email: process.env.E2E_USER_EMAIL, password: process.env.E2E_USER_PASSWORD,
     });
     expect(login.status).toBe(200);
     const cookie = login.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
     const authed = { headers: { Cookie: cookie } };

     // 2. Search. Indexing is asynchronous (Kafka → Elasticsearch), so poll.
     await eventually(async () => {
          const r = await http.get('/search/trains', {
               params: { from: process.env.E2E_FROM_CODE, to: process.env.E2E_TO_CODE, date: process.env.E2E_DATE },
          });
          return r.status === 200 && JSON.stringify(r.data).includes(process.env.E2E_SCHEDULE_ID);
     });

     // 3. Pick a seat that is still free (previous runs booked some), then book it.
     const seats = await http.get(`/inventory/schedules/${process.env.E2E_SCHEDULE_ID}/seats`, authed);
     expect(seats.status).toBe(200);
     const freeSeat = seats.data.data.seats.find((s) => s.status === 'AVAILABLE');
     if (!freeSeat) throw new Error('No AVAILABLE seat left on the seeded schedule — run `npm run seed` again');

     const booking = await http.post('/bookings/bookings', {
          scheduleId: process.env.E2E_SCHEDULE_ID,
          seatIds: [freeSeat.seatId],
          passengers: [{ name: 'E2E Tester', age: 30, gender: 'MALE' }],
          idempotencyKey: `e2e-${Date.now()}`,
     }, authed);
     expect(booking.status).toBe(201);
     const { bookingId, paymentOrder } = booking.data.data;
     expect(booking.data.data.status).toBe('PAYMENT_PENDING');

     // 4. Simulate Razorpay's payment.captured webhook, signed with the TEST secret.
     const body = JSON.stringify({
          event: 'payment.captured',
          payload: {
               payment: {
                    entity: {
                         id: `pay_e2e_${Date.now()}`,
                         order_id: paymentOrder.gatewayOrderId,
                         amount: Math.round(paymentOrder.amount * 100), // paise
                         status: 'captured',
                    },
               },
          },
     });
     const signature = crypto.createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');
     const hook = await http.post('/payments/webhooks/razorpay', body, {
          headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': signature },
     });
     expect(hook.status).toBe(200);

     // 5. The saga runs asynchronously over Kafka — poll until CONFIRMED.
     const confirmed = await eventually(async () => {
          const r = await http.get(`/bookings/bookings/${bookingId}`, authed);
          return r.data?.data?.status === 'CONFIRMED' ? r.data.data : null;
     });
     expect(confirmed.status).toBe('CONFIRMED');
}, 90_000);
