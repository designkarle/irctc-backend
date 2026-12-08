// Validated once at boot — see booking-service/src/config/index.js for the rules.
//
// This file used to ship REAL-LOOKING SECRETS as fallbacks:
//   JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET || "0f8bf908..."
// A missing env var meant every environment silently signed tokens with a key
// that is public in Git. Secrets now have no default: missing → refuse to boot.
const { z } = require('zod');
const { loadConfig, splitList } = require('../../../shared/utils/loadConfig');

const int = (def) => z.coerce.number().int().positive().default(def);
const secret = (name, min = 32) => z.string().min(min, `${name} must be at least ${min} chars`);

const schema = z.object({
     NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
     PORT: int(4001),
     LOG_LEVEL: z.enum(['error', 'warn', 'info', 'http', 'debug']).default('info'),

     // ── Backing services: REQUIRED ───────────────────────────────────────
     DATABASE_URL: z.string().min(1),
     REDIS_URL: z.string().min(1),
     KAFKA_BROKERS: z.string().min(1),
     KAFKA_CLIENT_ID: z.string().min(1).default('user-service'),
     ALLOWED_ORIGINS: z.string().min(1),

     // ── Secrets: REQUIRED, no fallbacks ──────────────────────────────────
     OTP_HMAC_SECRET: secret('OTP_HMAC_SECRET'),
     JWT_ACCESS_SECRET: secret('JWT_ACCESS_SECRET'),
     JWT_REFRESH_SECRET: secret('JWT_REFRESH_SECRET'),
     INTERNAL_SERVICE_KEY: secret('INTERNAL_SERVICE_KEY', 16),
     GOOGLE_CLIENT_ID: z.string().min(1),
     GOOGLE_CLIENT_SECRET: z.string().min(1).optional(), // not read by the code today

     // ── Tuning knobs ─────────────────────────────────────────────────────
     OTP_TTL: int(300),
     OTP_RATE_MAX_PER_HOUR: int(5),
     OTP_MAX_VERIFY_ATTEMPTS: int(5),
     ACCESS_TOKEN_EXP: z.string().min(1).default('15m'),
     REFRESH_TOKEN_EXP: z.string().min(1).default('7d'),
     ACCESS_TOKEN_EXP_SEC: int(900),
     REFRESH_TOKEN_EXP_SEC: int(604800),
     REDIS_USER_TTL: int(86400),

     // ─── Database connection pool (B5) ───────────────────────────────────
     // PER PROCESS. Keep (max x instances x services) < postgres max_connections.
     DB_POOL_MAX: int(10),
     DB_CONNECTION_TIMEOUT_MS: int(5000),
     DB_IDLE_TIMEOUT_MS: int(30000),
     DB_STATEMENT_TIMEOUT_MS: int(15000),

     SHUTDOWN_DRAIN_DELAY_MS: z.coerce.number().int().min(0).default(5000),
})
     // Same key for both tokens would let a refresh token pass as an access token.
     .refine((c) => c.JWT_ACCESS_SECRET !== c.JWT_REFRESH_SECRET, {
          message: 'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ',
          path: ['JWT_REFRESH_SECRET'],
     });

const env = loadConfig(schema, 'user-service');

const config = {
     ...env,
     SERVICE_NAME: require('../../package.json').name,
     KAFKA_BROKER_LIST: splitList(env.KAFKA_BROKERS),
     IS_PROD: env.NODE_ENV === 'production',
};

module.exports = { config };
