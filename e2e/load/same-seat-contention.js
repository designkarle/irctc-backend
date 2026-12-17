// k6 — Tatkal on one seat: 200 users press "Book" on the SAME seat at the SAME moment.
// Correctness under concurrency, not just speed: EXACTLY one must win.
//
//   k6 run -e SCHEDULE_ID=<id> -e SEAT_ID=<id> e2e/load/same-seat-contention.js
//
// The seat must be free before each run (re-run `npm run seed` in e2e/ for a fresh one).
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

// Hitting booking-service directly (local only) so we isolate the locking logic from
// gateway rate limits. Booking-service trusts x-user-id — which is exactly why it must
// never be reachable from the internet (Episode 8).
const BOOKING = __ENV.BOOKING_URL || 'http://localhost:4005';
const SCHEDULE_ID = __ENV.SCHEDULE_ID;
const SEAT_ID = __ENV.SEAT_ID;

const won = new Counter('bookings_won');
const lostCorrectly = new Counter('bookings_rejected_409');
const serverErrors = new Counter('bookings_5xx');

export const options = {
     scenarios: {
          tatkal: {
               executor: 'per-vu-iterations',
               vus: 200,           // 200 users...
               iterations: 1,      // ...each clicks "Book" exactly once, all at the same moment
               maxDuration: '60s',
          },
     },
     thresholds: {
          bookings_won: ['count==1'],     // EXACTLY one winner
          bookings_5xx: ['count==0'],     // losing must be a clean 409, never a crash
          http_req_duration: ['p(95)<2000'],
     },
};

export function setup() {
     if (!SCHEDULE_ID || !SEAT_ID) {
          throw new Error('Pass -e SCHEDULE_ID=<id> -e SEAT_ID=<id>');
     }
}

export default function () {
     const res = http.post(`${BOOKING}/bookings`, JSON.stringify({
          scheduleId: SCHEDULE_ID,
          seatIds: [SEAT_ID],
          passengers: [{ name: `User ${__VU}`, age: 30, gender: 'MALE' }],
          idempotencyKey: `k6-${__VU}-${Date.now()}`,
     }), { headers: { 'Content-Type': 'application/json', 'x-user-id': `k6-user-${__VU}` } });

     // Add 0 or 1 on EVERY request, so each counter always has data and its
     // threshold is a real check (a counter that was never touched proves nothing).
     won.add(res.status === 201 ? 1 : 0);
     lostCorrectly.add(res.status === 409 ? 1 : 0);
     serverErrors.add(res.status >= 500 ? 1 : 0);

     check(res, { 'answered 201 or 409': (r) => r.status === 201 || r.status === 409 });
}
