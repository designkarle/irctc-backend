const { z } = require('zod');

// Not lower-cased: existing accounts may have been stored with mixed case.
const email = z.string().trim().max(254).pipe(z.email());

const sendOtpSchema = z
     .object({
          firstName: z.string().trim().min(1).max(50),
          lastName: z.string().trim().min(1).max(50),
          email,
          // bcrypt silently ignores everything after 72 bytes.
          password: z.string().min(8, 'password must be at least 8 characters').max(72),
          confirmPassword: z.string(),
     })
     .refine((b) => b.password === b.confirmPassword, {
          message: 'Password mismatch',
          path: ['confirmPassword'],
     });

const verifyOtpSchema = z.object({
     otp: z.string().trim().regex(/^\d{6}$/, 'otp must be 6 digits'),
});

// No min length on login: accounts created before the 8-char rule must still log in.
const loginSchema = z.object({
     email,
     password: z.string().min(1).max(128),
});

const googleAuthSchema = z.object({
     idToken: z.string().min(1).max(4096),
});

module.exports = { sendOtpSchema, verifyOtpSchema, loginSchema, googleAuthSchema };
