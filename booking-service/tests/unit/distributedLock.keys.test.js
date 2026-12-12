jest.mock('../../src/config/redis', () => ({ RedisClient: { getInstance: jest.fn() } }));
const { buildLockKeys } = require('../../src/utils/distributedLock');

describe('buildLockKeys', () => {
     test('sorts seats so every caller locks in the same order (deadlock prevention)', () => {
          const a = buildLockKeys('sch1', ['S2', 'S1', 'S3']);
          const b = buildLockKeys('sch1', ['S3', 'S1', 'S2']);
          expect(a).toEqual(b);
          expect(a[0]).toBe('booking:lock:seat:sch1:S1');
     });

     test('does not mutate the caller array', () => {
          const seats = ['S2', 'S1'];
          buildLockKeys('sch1', seats);
          expect(seats).toEqual(['S2', 'S1']);
     });

     test('adds a segment suffix so different segments of the same seat do not collide', () => {
          expect(buildLockKeys('sch1', ['S1'], 2, 5)).toEqual(['booking:lock:seat:sch1:S1:2:5']);
     });
});