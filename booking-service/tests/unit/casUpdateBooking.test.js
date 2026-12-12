// Mock every module that would open a connection at require() time.
// We're testing what casUpdateBooking SENDS to Prisma and how it REACTS — not Postgres.
jest.mock('../../src/config/prisma', () => ({ booking: { updateMany: jest.fn() } }));
jest.mock('../../src/config/redis', () => ({ RedisClient: { getInstance: jest.fn() } }));
jest.mock('../../src/config/kafka', () => ({}));

const prisma = require('../../src/config/prisma');
const { casUpdateBooking } = require('../../src/services/booking.service');

describe('casUpdateBooking (optimistic locking)', () => {
     beforeEach(() => jest.clearAllMocks());

     test('updates only when the version matches, and increments it', async () => {
          prisma.booking.updateMany.mockResolvedValue({ count: 1 });

          await casUpdateBooking('bk1', 3, { status: 'CONFIRMED' });

          expect(prisma.booking.updateMany).toHaveBeenCalledWith({
               where: { id: 'bk1', version: 3 },
               data: { status: 'CONFIRMED', version: { increment: 1 } },
          });
     });

     test('throws StaleStateError when another process changed the row first', async () => {
          prisma.booking.updateMany.mockResolvedValue({ count: 0 });

          // handlePaymentSuccess branches on error.code === 'STALE_STATE', so pin that too.
          await expect(casUpdateBooking('bk1', 3, { status: 'CONFIRMED' }))
               .rejects.toMatchObject({
                    name: expect.stringMatching(/Stale/),
                    code: 'STALE_STATE',
                    statusCode: 409,
               });
     });
});
