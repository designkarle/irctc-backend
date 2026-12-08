const { z } = require('zod');

const id = z.string().trim().min(1).max(64);
const SEAT_TYPES = ['LOWER', 'MIDDLE', 'UPPER', 'SIDE_LOWER', 'SIDE_UPPER'];
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'must be HH:MM');

// ── Stations ────────────────────────────────────────────────────────────────
const createStationSchema = z.object({
     name: z.string().trim().min(1).max(100),
     code: z.string().trim().regex(/^[A-Za-z]{2,6}$/, 'code must be 2-6 letters').transform((c) => c.toUpperCase()),
     city: z.string().trim().min(1).max(100),
     state: z.string().trim().min(1).max(100),
});

// Capped: an uncapped ?limit=1000000 is a free denial-of-service.
// 100 (not 50) because the admin route builder loads up to 100 stations at once.
const listStationsQuerySchema = z.object({
     page: z.coerce.number().int().min(1).max(10_000).default(1),
     limit: z.coerce.number().int().min(1).max(100).default(50),
     search: z.string().trim().max(100).optional(),
});

// ── Trains & routes ─────────────────────────────────────────────────────────
const seat = z.object({
     seatNumber: z.coerce.number().int().positive().max(10_000),
     seatType: z.enum(SEAT_TYPES),
     price: z.coerce.number().positive().max(1_000_000),
});

const createTrainSchema = z.object({
     trainNumber: z.string().trim().regex(/^\d{4,6}$/, 'trainNumber must be 4-6 digits'),
     trainName: z.string().trim().min(1).max(100),
     coachName: z.string().trim().min(1).max(20),
     seats: z
          .array(seat)
          .min(1, 'At least one seat must be defined')
          .max(2000)
          .refine((s) => new Set(s.map((x) => x.seatNumber)).size === s.length, 'seatNumber must be unique'),
});

const routeStop = z.object({
     stationId: id,
     sequenceNumber: z.coerce.number().int().positive(),
     arrivalTime: hhmm.nullish(),
     departureTime: hhmm.nullish(),
     distanceFromOrigin: z.coerce.number().nonnegative().default(0),
});

const createRouteSchema = z.object({
     trainId: id,
     stations: z
          .array(routeStop)
          .min(2, 'A route must have at least 2 stations (origin and destination)')
          .max(200)
          .refine((s) => new Set(s.map((x) => x.stationId)).size === s.length, 'a station can appear only once in a route')
          .refine((s) => new Set(s.map((x) => x.sequenceNumber)).size === s.length, 'sequenceNumber must be unique'),
});

// ── Schedules ───────────────────────────────────────────────────────────────
const date = z.union([z.iso.date(), z.iso.datetime()], { error: 'must be a date (YYYY-MM-DD)' });

const createScheduleSchema = z.object({
     trainId: id,
     departureDate: date,
});

const listSchedulesQuerySchema = z.object({
     trainId: id.optional(),
     status: z.enum(['ACTIVE', 'CANCELLED']).optional(),
     date: date.optional(),
});

module.exports = {
     createStationSchema,
     listStationsQuerySchema,
     createTrainSchema,
     createRouteSchema,
     createScheduleSchema,
     listSchedulesQuerySchema,
};
