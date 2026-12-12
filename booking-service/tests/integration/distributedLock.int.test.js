const { RedisContainer } = require('@testcontainers/redis');

let container;
let locks;
let RedisClient;

beforeAll(async () => {
     container = await new RedisContainer('redis:7-alpine').start();
     process.env.REDIS_URL = container.getConnectionUrl();
     jest.resetModules();                         // re-read config with the new REDIS_URL
     locks = require('../../src/utils/distributedLock');
     ({ RedisClient } = require('../../src/config/redis'));
});

afterAll(async () => {
     await RedisClient.closeConnection?.();
     await container?.stop();
});

beforeEach(async () => {
     await RedisClient.getInstance().flushall();
});

describe('seat locks (real Redis)', () => {
     test('only one of two bookings can hold the same seat', async () => {
          const a = await locks.acquireSeatLocks('sch1', ['S1', 'S2'], 'booking-A', 60);
          const b = await locks.acquireSeatLocks('sch1', ['S2', 'S3'], 'booking-B', 60);
          expect(a.acquired).toBe(true);
          expect(b.acquired).toBe(false);
     });

     test('all-or-nothing: a failed multi-seat lock leaves no partial locks behind', async () => {
          await locks.acquireSeatLocks('sch1', ['S2'], 'booking-A', 60);
          await locks.acquireSeatLocks('sch1', ['S1', 'S2', 'S3'], 'booking-B', 60); // fails on S2
          const c = await locks.acquireSeatLocks('sch1', ['S1', 'S3'], 'booking-C', 60);
          expect(c.acquired).toBe(true); // S1 and S3 were never left locked by B
     });

     test('a booking cannot release a lock it does not own', async () => {
          const a = await locks.acquireSeatLocks('sch1', ['S1'], 'booking-A', 60);
          await locks.releaseSeatLocks('sch1', ['S1'], 'booking-B-value', undefined, undefined);
          const b = await locks.acquireSeatLocks('sch1', ['S1'], 'booking-B', 60);
          expect(a.acquired).toBe(true);
          expect(b.acquired).toBe(false); // still held by A
     });

     test('100 concurrent attempts on one seat → exactly one winner', async () => {
          const attempts = Array.from({ length: 100 }, (_, i) =>
               locks.acquireSeatLocks('sch1', ['S9'], `booking-${i}`, 60));
          const results = await Promise.all(attempts);
          expect(results.filter((r) => r.acquired)).toHaveLength(1);
     });

     test('locks expire after their TTL (a crashed holder cannot block a seat forever)', async () => {
          await locks.acquireSeatLocks('sch1', ['S1'], 'booking-A', 1);
          await new Promise((r) => setTimeout(r, 1500));
          const b = await locks.acquireSeatLocks('sch1', ['S1'], 'booking-B', 60);
          expect(b.acquired).toBe(true);
     });
});