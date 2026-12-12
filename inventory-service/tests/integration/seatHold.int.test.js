// Seat holds against a REAL Postgres.
//
// lockSeats takes row locks with `SELECT ... FOR UPDATE NOWAIT`. NOWAIT means a
// second transaction that wants the same row does NOT queue behind the first: it
// fails immediately with "could not obtain lock". Only Postgres can prove that.
const { execSync } = require('child_process');
const path = require('path');
const { PostgreSqlContainer } = require('@testcontainers/postgresql');

let pg;
let svc;
let prisma;
let scheduleSeq = 0;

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
     svc = require('../../src/services/inventory.service');
}, 120_000);

afterAll(async () => {
     await prisma?.$disconnect();
     await pg?.stop();
});

/** Create a schedule's inventory the way the SCHEDULE_CREATED event does. */
async function seedSchedule(seatCount = 3) {
     scheduleSeq += 1;
     const scheduleId = `sch_${scheduleSeq}`;
     await svc.initializeInventory({
          scheduleId,
          trainId: 'tr_1',
          trainNumber: '12301',
          trainName: 'Rajdhani Express',
          departureDate: '2026-12-20',
          seats: Array.from({ length: seatCount }, (_, i) => ({
               seatId: `${scheduleId}_S${i + 1}`,
               seatNumber: i + 1,
               seatType: 'LOWER',
               price: 1200,
          })),
     });
     return scheduleId;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('two users hold the same seat at the same time: exactly one wins, counts stay correct', async () => {
     const scheduleId = await seedSchedule(3);
     const seat = `${scheduleId}_S1`;

     const results = await Promise.allSettled([
          svc.lockSeats(scheduleId, [seat], 'user-A', 300),
          svc.lockSeats(scheduleId, [seat], 'user-B', 300),
     ]);

     expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
     expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);

     // No double-decrement: one seat locked, two still available.
     const schedule = await prisma.scheduleInventory.findUnique({ where: { scheduleId } });
     expect(schedule).toMatchObject({ available: 2, locked: 1, booked: 0 });
});

test('NOWAIT: a transaction holding the row makes lockSeats fail fast instead of queueing', async () => {
     const scheduleId = await seedSchedule(1);
     const seat = `${scheduleId}_S1`;

     // Another transaction grabs the row lock and sits on it for 2 seconds.
     let release;
     const holding = new Promise((r) => { release = r; });
     const holder = prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM seat_inventories WHERE "seatId" = ${seat} FOR UPDATE`;
          await holding;
     }, { timeout: 10_000 });
     await sleep(200); // let the holder acquire the lock

     const started = Date.now();
     await expect(svc.lockSeats(scheduleId, [seat], 'user-B', 300))
          .rejects.toThrow(/could not obtain lock/i);
     const elapsed = Date.now() - started;

     release();
     await holder;

     // retryTransaction backs off 50 ms + 100 ms; without NOWAIT this call would have
     // blocked until the holder committed.
     expect(elapsed).toBeLessThan(1500);
});
