// The transactional outbox against a REAL Postgres.
//
// The promise: an event row exists IF AND ONLY IF the state change committed, and
// the relay delivers it even if Kafka was down when it was written. Kafka itself
// is replaced by a fake sendMessage: we're testing the database half.
const { execSync } = require('child_process');
const path = require('path');
const { PostgreSqlContainer } = require('@testcontainers/postgresql');

let pg;
let prisma;
let outbox;
const sendMessage = jest.fn();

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
     const logger = require('../../src/config/logger');
     const { createOutbox } = require('../../../shared/utils/outbox');
     outbox = createOutbox({ prisma, logger, sendMessage });
}, 120_000);

afterAll(async () => {
     await prisma?.$disconnect();
     await pg?.stop();
});

beforeEach(async () => {
     sendMessage.mockReset();
     await prisma.outboxEvent.deleteMany();
     await prisma.idempotencyRecord.deleteMany();
});

// Any state change will do; an idempotency record is the simplest row in this schema.
const changeStateAndEnqueue = (tx, key) => Promise.all([
     tx.idempotencyRecord.create({ data: { eventKey: key, status: 'COMPLETED' } }),
     outbox.enqueue(tx, { topic: 'booking.confirmed', key: `booking-${key}`, payload: { bookingId: key } }),
]);

test('commit: the state change and its event row land together', async () => {
     await prisma.$transaction((tx) => changeStateAndEnqueue(tx, 'bk_1'));

     expect(await prisma.idempotencyRecord.count()).toBe(1);
     const rows = await prisma.outboxEvent.findMany();
     expect(rows).toHaveLength(1);
     expect(rows[0]).toMatchObject({ topic: 'booking.confirmed', eventKey: 'booking-bk_1', publishedAt: null });
});

test('rollback: no state change, and NO event row either', async () => {
     await expect(prisma.$transaction(async (tx) => {
          await changeStateAndEnqueue(tx, 'bk_2');
          throw new Error('something failed after the writes');
     })).rejects.toThrow('something failed');

     expect(await prisma.idempotencyRecord.count()).toBe(0);
     expect(await prisma.outboxEvent.count()).toBe(0);
});

test('relay: publishes the row and marks it published, exactly once', async () => {
     await prisma.$transaction((tx) => changeStateAndEnqueue(tx, 'bk_3'));
     sendMessage.mockResolvedValue();

     await expect(outbox.relayOnce()).resolves.toEqual({ published: 1, failed: 0 });
     await expect(outbox.relayOnce()).resolves.toEqual({ published: 0, failed: 0 });

     expect(sendMessage).toHaveBeenCalledTimes(1);
     expect(sendMessage).toHaveBeenCalledWith('booking.confirmed', 'booking-bk_3', { bookingId: 'bk_3' }, {});
     const row = await prisma.outboxEvent.findFirst();
     expect(row.publishedAt).not.toBeNull();
});

test('Kafka down: the row stays queued with the error recorded, ready to retry', async () => {
     await prisma.$transaction((tx) => changeStateAndEnqueue(tx, 'bk_4'));
     sendMessage.mockRejectedValue(new Error('KafkaJSConnectionError: broker down'));

     await expect(outbox.relayOnce()).resolves.toEqual({ published: 0, failed: 1 });

     const row = await prisma.outboxEvent.findFirst();
     expect(row.publishedAt).toBeNull();
     expect(row.attempts).toBe(1);
     expect(row.lastError).toMatch(/broker down/);
     expect(row.nextAttemptAt.getTime()).toBeGreaterThan(Date.now()); // backed off
});
