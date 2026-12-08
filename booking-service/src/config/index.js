// Config is validated ONCE, at boot. Missing or malformed → the process refuses
// to start and prints every problem at once (shared/utils/loadConfig.js).
//
// Rules:
//   1. No silent defaults for anything environment-specific (URLs, hosts,
//      credentials). Inside a container `localhost` is the container itself, so a
//      `|| 'http://localhost:4007'` fallback boots green and fails at the first
//      real booking.
//   2. Defaults are fine for tuning knobs that are safe everywhere.
//   3. Every variable read here appears in .env.example.
const { z } = require('zod');
const { loadConfig, splitList } = require('../../../shared/utils/loadConfig');

// Every env var is a string, so numbers are coerced explicitly.
const url = z.url();
const int = (def) => z.coerce.number().int().positive().default(def);

const schema = z.object({
     NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
     PORT: int(4005),
     LOG_LEVEL: z.enum(['error', 'warn', 'info', 'http', 'debug']).default('info'),

     // ── Backing services: REQUIRED, no fallbacks ───────────────────────────
     DATABASE_URL: z.string().min(1),
     REDIS_URL: z.string().min(1),
     KAFKA_BROKERS: z.string().min(1), // comma-separated: "b1:9092,b2:9092"
     KAFKA_CLIENT_ID: z.string().min(1).default('booking-service'),
     ALLOWED_ORIGINS: z.string().min(1),

     // ── Other services: REQUIRED, no localhost fallback ───────────────────
     INVENTORY_SERVICE_URL: url,
     PAYMENT_SERVICE_URL: url,
     USER_SERVICE_URL: url,
     ADMIN_SERVICE_URL: url,

     // ── Secrets ──────────────────────────────────────────────────────────
     INTERNAL_SERVICE_KEY: z.string().min(16, 'INTERNAL_SERVICE_KEY must be at least 16 chars'),

     // ── Tuning knobs: safe defaults are fine here ────────────────────────
     BOOKING_TTL_SECONDS: int(600),
     LOCK_TTL_SECONDS: int(600),
     BOOKING_EXPIRY_CHECK_INTERVAL_MS: int(30000),

     // How long a booking may sit in a transient state (CONFIRMING / CANCELLING)
     // before the sweeper assumes the owning process died and resumes the saga.
     // Must exceed a worst-case confirm — inventory call with retries — so we never
     // interfere with a request that is merely slow.
     STUCK_BOOKING_THRESHOLD_MS: int(120000),

     // Max bookings processed per expiry tick. Bounds memory and cycle duration when
     // a backlog has built up; the next tick picks up where this one left off.
     EXPIRY_JOB_BATCH_SIZE: int(500),

     // ─── Database connection pool (B5) ───────────────────────────────────
     // PER PROCESS. Keep (max x instances x services) < postgres max_connections.
     DB_POOL_MAX: int(10),
     DB_CONNECTION_TIMEOUT_MS: int(5000),
     DB_IDLE_TIMEOUT_MS: int(30000),
     DB_STATEMENT_TIMEOUT_MS: int(15000),

     // ─── Graceful shutdown ───────────────────────────────────────────────
     // How long /readyz reports 503 before the HTTP server closes. ~ the load
     // balancer's health-check interval in production.
     SHUTDOWN_DRAIN_DELAY_MS: z.coerce.number().int().min(0).default(5000),
});

const env = loadConfig(schema, 'booking-service');

const config = {
     ...env,
     SERVICE_NAME: require('../../package.json').name,
     KAFKA_BROKER_LIST: splitList(env.KAFKA_BROKERS),
     IS_PROD: env.NODE_ENV === 'production',
};

module.exports = { config };
