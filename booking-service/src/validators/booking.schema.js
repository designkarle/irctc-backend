const { z } = require('zod');

const MAX_SEATS_PER_BOOKING = 6; // IRCTC allows max 6 passengers per PNR

// Keep any extra passenger fields the service may use later (berth preference, etc.).
const passenger = z.looseObject({
     name: z.string().trim().min(1).max(100),
     age: z.coerce.number().int().min(1).max(125), // the form sends age as a string
     gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
});

const createBookingSchema = z
     .object({
          scheduleId: z.string().min(1).max(64),
          seatIds: z
               .array(z.string().min(1).max(64))
               .min(1)
               .max(MAX_SEATS_PER_BOOKING)
               // ["S12","S12"] used to pass: same seat twice → duplicate lock keys
               // in one Lua script, inventory asked to hold one seat for two people.
               .refine((ids) => new Set(ids).size === ids.length, 'seatIds must be unique'),
          passengers: z.array(passenger).min(1).max(MAX_SEATS_PER_BOOKING),
          idempotencyKey: z.string().min(8).max(128),
          fromStationId: z.string().min(1).nullish(),
          toStationId: z.string().min(1).nullish(),
          fromSeq: z.coerce.number().int().nonnegative().nullish(),
          toSeq: z.coerce.number().int().positive().nullish(),
     })
     .refine((b) => b.seatIds.length === b.passengers.length, {
          message: 'seatIds and passengers must have the same length',
          path: ['seatIds'],
     })
     .refine((b) => (b.fromSeq == null) === (b.toSeq == null), {
          message: 'fromSeq and toSeq must be provided together',
          path: ['fromSeq'],
     })
     .refine((b) => b.fromSeq == null || b.fromSeq < b.toSeq, {
          message: 'fromSeq must be before toSeq',
          path: ['fromSeq'],
     });

const BOOKING_STATUSES = [
     'PENDING', 'SEATS_HELD', 'PAYMENT_PENDING', 'CONFIRMING', 'CONFIRMED',
     'CANCELLING', 'FAILED', 'CANCELLED', 'EXPIRED',
];

// An uncapped ?limit=1000000 is a free denial-of-service: one request, one giant query.
const listBookingsQuerySchema = z.object({
     status: z.enum(BOOKING_STATUSES).optional(),
     page: z.coerce.number().int().min(1).max(10_000).default(1),
     limit: z.coerce.number().int().min(1).max(50).default(10),
});

const verifyPaymentSchema = z.object({
     razorpayPaymentId: z.string().trim().min(1).max(64),
     razorpaySignature: z.string().trim().min(1).max(256),
});

module.exports = { createBookingSchema, listBookingsQuerySchema, verifyPaymentSchema };
