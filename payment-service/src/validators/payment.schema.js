const { z } = require('zod');

// These routes are internal (booking-service only), and still validated: the
// service must never assume "someone upstream checked it".

const id = z.string().trim().min(1).max(128);

const createPaymentOrderSchema = z.object({
     bookingId: id,
     userId: id,
     // Amount in rupees. Upper bound is a sanity cap, not a business rule.
     amount: z.coerce.number().positive().max(10_000_000),
     idempotencyKey: z.string().min(1).max(200),
});

const verifyPaymentSchema = z.object({
     gatewayPaymentId: z.string().trim().min(1).max(64),
     gatewaySignature: z.string().trim().min(1).max(256),
});

const refundSchema = z.object({
     paymentOrderId: id,
     amount: z.coerce.number().positive().max(10_000_000),
     reason: z.string().max(500).nullish(),
     idempotencyKey: z.string().min(1).max(200),
});

module.exports = { createPaymentOrderSchema, verifyPaymentSchema, refundSchema };
