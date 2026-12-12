/**
 * Kafka event contracts — the "coupler specification" between services.
 *
 * One schema per topic in shared/constants/kafka-topics.js. Each describes the
 * payload AS IT TRAVELS OVER THE WIRE, i.e. after JSON.stringify: dates are ISO
 * strings, money is a JSON number.
 *
 *   - Every PRODUCER tests that what it builds matches its schema.
 *   - Every CONSUMER tests that it handles a message matching the schema.
 *
 * So the two sides can't drift apart without a test going red, and neither has to
 * run the other to find out.
 *
 * Rules for editing:
 *   - Adding an OPTIONAL field is safe.
 *   - Removing a field, renaming it or changing its type is a BREAKING change:
 *     every consumer must be ready before the producer ships it.
 *   - Schemas list what consumers RELY ON. Objects are "loose" (extra fields are
 *     allowed and kept) where the producer sends a whole database row.
 */
const { z } = require('zod');

// ── Building blocks ─────────────────────────────────────────────────────────
const money = z.number().positive().finite();     // the contract says: a NUMBER, in rupees
const moneyOrZero = z.number().nonnegative().finite();
const id = z.string().min(1);
const isoDate = z.iso.datetime();                  // what Date#toISOString() produces
const email = z.email();
const seatType = z.enum(['LOWER', 'MIDDLE', 'UPPER', 'SIDE_LOWER', 'SIDE_UPPER']);
const seatNumber = z.number().int().positive();      // Int in every Prisma schema

// Booking events carry the user's email/firstName for notification-service.
// Enrichment is best effort (user-service may be down), so they can be missing:
// notification-service skips the email in that case rather than failing.
const bookingEventBase = {
     bookingId: id,
     userId: id,
     scheduleId: id,
     email: email.optional(),
     firstName: z.string().optional(),
};

// Admin envelope: { eventType, data: <database row>, timestamp }
const adminEnvelope = (eventType, data) => z.object({
     eventType: z.literal(eventType),
     data,
     timestamp: isoDate,
});

// Declared in kafka-topics.js but nothing publishes it yet. Rejects every payload,
// so the first producer is forced to write the real contract here.
const reserved = z.never();

const schemas = {
     // ── user-service → notification-service ────────────────────────────────
     'notification.otp-email': z.object({
          email,
          otp: z.string().min(4),
          ttlMinutes: z.number().positive(),
     }),
     'notification.welcome-email': z.object({
          email,
          firstName: z.string().min(1),
     }),
     'notification.booking-email': reserved,
     'notification.payment-email': reserved,

     // ── admin-service → inventory / search / booking ───────────────────────
     'admin.station-created': adminEnvelope('STATION_CREATED', z.looseObject({
          id,
          name: z.string().min(1),
          code: z.string().min(1),
     })),
     // The raw train row, with its seats.
     'admin.train-created': z.looseObject({
          id,
          trainNumber: z.string().min(1),
          trainName: z.string().min(1),
          seats: z.array(z.looseObject({ id, seatNumber, seatType, price: money })),
     }),
     // The route row with its stations, plus the train and its seats (search indexes both).
     'admin.route-created': z.looseObject({
          id,
          routeStations: z.array(z.looseObject({
               sequenceNumber: z.number().int().nonnegative(),
               station: z.looseObject({ id, name: z.string(), code: z.string() }),
          })),
          train: z.looseObject({
               id,
               trainNumber: z.string().min(1),
               seats: z.array(z.looseObject({ seatType })),
          }),
     }),
     'admin.schedule-created': z.object({
          scheduleId: id,
          trainId: id,
          trainNumber: z.string().min(1),
          trainName: z.string().min(1),
          coachName: z.string().nullish(),
          totalSeats: z.number().int().positive(),
          departureDate: z.string().min(1),
          status: z.string(),
          seats: z.array(z.object({
               seatId: id,
               seatNumber,
               seatType,
               price: money,
          })).min(1),
          route: z.array(z.object({
               stationId: id,
               stationName: z.string(),
               stationCode: z.string(),
               city: z.string().nullish(),
               sequenceNumber: z.number().int().nonnegative(),
               arrivalTime: z.string().nullish(),
               departureTime: z.string().nullish(),
               distanceFromOrigin: z.number().nonnegative().nullish(),
          })),
     }),
     // The schedule row. NOTE: its id is `data.id`, not `scheduleId` —
     // every consumer must read it from there.
     'admin.schedule-cancelled': adminEnvelope('SCHEDULE_CANCELLED', z.looseObject({
          id,
          trainId: id,
          status: z.literal('CANCELLED'),
     })),
     'admin.train-updated': reserved,
     'admin.station-updated': reserved,
     'admin.route-updated': reserved,

     // ── inventory-service → search-service ─────────────────────────────────
     'inventory.seat-availability-updated': z.object({
          scheduleId: id,
          trainId: id,
          available: z.number().int().nonnegative(),
          locked: z.number().int().nonnegative(),
          booked: z.number().int().nonnegative(),
     }),

     // ── booking-service → notification-service ─────────────────────────────
     'booking.confirmed': z.object({
          ...bookingEventBase,
          trainNumber: z.string().min(1),
          trainName: z.string().min(1),
          fromStationName: z.string().nullable(),
          toStationName: z.string().nullable(),
          departureDate: isoDate,
          seats: z.array(z.object({ seatNumber, seatType: z.string().min(1), price: money })).min(1),
          passengers: z.array(z.object({
               name: z.string().min(1),
               age: z.number().int().positive(),
               gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
          })).min(1),
          totalAmount: money,
          confirmedAt: isoDate,
     }),
     'booking.cancelled': z.object({
          ...bookingEventBase,
          reason: z.string().min(1),
          refundAmount: moneyOrZero,    // 0 when nothing was charged
          cancelledAt: isoDate,
     }),
     'booking.failed': z.object({
          ...bookingEventBase,
          reason: z.string().min(1),
          failedAt: isoDate,
     }),

     // ── payment-service → booking-service ──────────────────────────────────
     'payment.success': z.object({
          paymentOrderId: id,
          bookingId: id,
          gatewayPaymentId: id,
          amount: money,
          capturedAt: isoDate,
     }),
     'payment.failed': z.object({
          paymentOrderId: id,
          bookingId: id,
          reason: z.string(),
          failedAt: isoDate,
     }),
};

module.exports = { schemas };
