/**
 * Seed the data the e2e test needs, against a RUNNING stack.
 *
 *   1. The e2e user, written straight into user-service's database with a bcrypt
 *      password. Signup needs an emailed OTP that a test can't read, and we never
 *      add "if test mode, skip OTP" to production code. Seed data instead.
 *   2. Two stations, a train with seats, its route and one schedule, created
 *      through the real admin API, so the SCHEDULE_CREATED event flows to
 *      inventory and search exactly as in production.
 *
 * Writes the ids it created to e2e/seed.env (git-ignored), which the e2e test reads.
 * Safe to re-run: the user is reset, everything else gets fresh unique names.
 *
 *   cd e2e && npm run seed
 */
require('./loadEnv');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const bcrypt = require('bcryptjs');
const { Client } = require('pg');

const API = process.env.E2E_API_URL || 'http://localhost:4000/api';
const EMAIL = process.env.E2E_USER_EMAIL;
const PASSWORD = process.env.E2E_USER_PASSWORD;
const USER_DB = process.env.E2E_USER_DATABASE_URL;
const SEAT_COUNT = 6;

const http = axios.create({ baseURL: API, validateStatus: () => true });

function required(name, value) {
     if (!value) throw new Error(`${name} is not set (see e2e/.env.example)`);
     return value;
}

/** Fail with the server's message instead of a bare status code. */
function expectStatus(res, status, what) {
     if (res.status !== status) {
          throw new Error(`${what}: expected ${status}, got ${res.status} ${JSON.stringify(res.data)}`);
     }
     return res.data.data;
}

const eventually = async (fn, { timeoutMs = 30000, everyMs = 1000, what = 'condition' } = {}) => {
     const end = Date.now() + timeoutMs;
     for (;;) {
          const result = await fn();
          if (result) return result;
          if (Date.now() > end) throw new Error(`${what} not met within ${timeoutMs} ms`);
          await new Promise((r) => setTimeout(r, everyMs));
     }
};

async function upsertUser() {
     const db = new Client({ connectionString: required('E2E_USER_DATABASE_URL', USER_DB) });
     await db.connect();
     try {
          const hash = await bcrypt.hash(required('E2E_USER_PASSWORD', PASSWORD), 12);
          await db.query(
               `INSERT INTO "User" (id, "firstName", "lastName", email, password, "emailVerified", "updatedAt")
                VALUES ($1, 'E2E', 'Tester', $2, $3, true, NOW())
                ON CONFLICT (email) DO UPDATE SET password = EXCLUDED.password, "emailVerified" = true, "updatedAt" = NOW()`,
               [crypto.randomUUID(), required('E2E_USER_EMAIL', EMAIL), hash]
          );
     } finally {
          await db.end();
     }
}

async function login() {
     const res = await http.post('/users/auth/login', { email: EMAIL, password: PASSWORD });
     expectStatus(res, 200, 'login');
     const cookie = res.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
     return { headers: { Cookie: cookie } };
}

// Station codes are 2-6 letters and unique, train numbers 4-6 digits and unique.
const randomLetters = (n) => Array.from({ length: n }, () => String.fromCharCode(65 + crypto.randomInt(26))).join('');
const randomDigits = (n) => String(crypto.randomInt(10 ** (n - 1), 10 ** n));

async function main() {
     await upsertUser();
     console.log(`✔ user ${EMAIL}`);

     const authed = await login();
     const tag = randomLetters(3);

     const from = expectStatus(await http.post('/admins/stations/station',
          { name: `E2E Origin ${tag}`, code: `EO${tag}`, city: 'Delhi', state: 'Delhi' }, authed), 201, 'create origin station');
     const to = expectStatus(await http.post('/admins/stations/station',
          { name: `E2E Destination ${tag}`, code: `ED${tag}`, city: 'Mumbai', state: 'Maharashtra' }, authed), 201, 'create destination station');
     console.log(`✔ stations ${from.code} → ${to.code}`);

     const train = expectStatus(await http.post('/admins/trains/train', {
          trainNumber: randomDigits(5),
          trainName: `E2E Express ${tag}`,
          coachName: 'A1',
          seats: Array.from({ length: SEAT_COUNT }, (_, i) => ({ seatNumber: i + 1, seatType: 'LOWER', price: 1200 })),
     }, authed), 201, 'create train');
     console.log(`✔ train ${train.trainNumber} with ${SEAT_COUNT} seats`);

     expectStatus(await http.post('/admins/trains/route', {
          trainId: train.id,
          stations: [
               { stationId: from.id, sequenceNumber: 1, departureTime: '16:00', distanceFromOrigin: 0 },
               { stationId: to.id, sequenceNumber: 2, arrivalTime: '08:00', distanceFromOrigin: 1384 },
          ],
     }, authed), 201, 'create route');

     const date = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 10);
     const schedule = expectStatus(await http.post('/admins/schedules/schedule',
          { trainId: train.id, departureDate: date }, authed), 201, 'create schedule');
     console.log(`✔ schedule ${schedule.id} on ${date}`);

     // SCHEDULE_CREATED travels over Kafka; wait until inventory has the seats.
     await eventually(async () => {
          const r = await http.get(`/inventory/schedules/${schedule.id}/seats`, authed);
          return r.status === 200 && r.data.data.seats.length === SEAT_COUNT;
     }, { what: 'inventory to receive the schedule' });
     console.log('✔ inventory has the seats');

     const env = [
          `E2E_FROM_CODE=${from.code}`,
          `E2E_TO_CODE=${to.code}`,
          `E2E_DATE=${date}`,
          `E2E_SCHEDULE_ID=${schedule.id}`,
          // Each k6 contention run (and each e2e run) uses up one seat. Spare ids:
          ...train.seats.map((s) => `# k6: -e SCHEDULE_ID=${schedule.id} -e SEAT_ID=${s.id}   (seat ${s.seatNumber})`),
     ].join('\n');
     fs.writeFileSync(path.join(__dirname, 'seed.env'), `${env}\n`);
     console.log(`\nWrote e2e/seed.env:\n${env}`);
}

main().catch((err) => {
     console.error(`\n✖ seed failed: ${err.message}`);
     process.exit(1);
});
