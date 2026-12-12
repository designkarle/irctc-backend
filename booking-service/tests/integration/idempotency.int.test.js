// Idempotency against a REAL Postgres.
//
// claimIdempotency relies on the UNIQUE constraint on eventKey: two inserts with
// the same key, and Postgres guarantees exactly one wins (Prisma error P2002).
// A mock can't prove that — only the real database can.
const { execSync } = require('child_process');
const path = require('path');
const { PostgreSqlContainer } = require('@testcontainers/postgresql');

let pg;
let svc;
let prisma;

beforeAll(async () => {
     pg = await new PostgreSqlContainer('postgres:15-alpine').start();
     process.env.DATABASE_URL = pg.getConnectionUri();

     // Apply the REAL migrations — the same command production will run (Episode 8).
     execSync('npx prisma migrate deploy', {
          cwd: path.join(__dirname, '../..'),
          env: { ...process.env },
          stdio: 'inherit',
     });

     // Re-require everything so config/prisma pick up the container's DATABASE_URL.
     jest.resetModules();
     jest.doMock('../../src/config/redis', () => ({ RedisClient: { getInstance: jest.fn() } }));
     prisma = require('../../src/config/prisma');
     svc = require('../../src/services/booking.service');
}, 120_000);

afterAll(async () => {
     await prisma?.$disconnect();
     await pg?.stop();
});

test('two simultaneous claims with the same key: exactly one wins', async () => {
     const results = await Promise.allSettled([
          svc.claimIdempotency('key-1'),
          svc.claimIdempotency('key-1'),
     ]);

     const claimed = results.filter((r) => r.status === 'fulfilled' && r.value.claimed);
     const conflicts = results.filter((r) => r.status === 'rejected' && r.reason.statusCode === 409);

     expect(claimed).toHaveLength(1);
     expect(conflicts).toHaveLength(1);
});

test('a completed key replays the stored response instead of booking again', async () => {
     await svc.claimIdempotency('key-2');
     await svc.completeIdempotency('key-2', { bookingId: 'bk-42' });

     await expect(svc.claimIdempotency('key-2')).resolves.toEqual({ replay: { bookingId: 'bk-42' } });
});

test('a released claim can be claimed again (the client may retry after a failure)', async () => {
     await svc.claimIdempotency('key-3');
     await svc.releaseIdempotency('key-3');

     await expect(svc.claimIdempotency('key-3')).resolves.toEqual({ claimed: true });
});
