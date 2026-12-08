// Validated once at boot — see booking-service/src/config/index.js for the rules.
//
// The gateway used to fall back to http://localhost:400X for every service.
// Inside a container, localhost is the gateway itself — the gateway would boot
// green and 503 every request. Service URLs are now required.
const { z } = require('zod');
const { loadConfig } = require('../../../shared/utils/loadConfig');

const url = z.url();
const int = (def) => z.coerce.number().int().positive().default(def);

const schema = z.object({
     NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
     PORT: int(4000),
     LOG_LEVEL: z.enum(['error', 'warn', 'info', 'http', 'debug']).default('info'),

     // ── Backing services ─────────────────────────────────────────────────
     REDIS_URL: z.string().min(1),
     ALLOWED_ORIGINS: z.string().min(1),

     // ── Secrets ──────────────────────────────────────────────────────────
     // Only the ACCESS secret: the gateway verifies access tokens and nothing
     // else. The refresh secret stays in user-service (least privilege).
     JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 chars'),

     // ── Downstream services: REQUIRED, no localhost fallback ─────────────
     USER_SERVICE_URL: url,
     SEARCH_SERVICE_URL: url,
     ADMIN_SERVICE_URL: url,
     BOOKING_SERVICE_URL: url,
     PAYMENT_SERVICE_URL: url,
     INVENTORY_SERVICE_URL: url,
     // notification-service has no public API; nothing routes to it.
     NOTIFICATION_SERVICE_URL: url.optional(),

     // ── Tuning knobs ─────────────────────────────────────────────────────
     RATE_LIMIT_WINDOW_MS: int(900000),
     RATE_LIMIT_MAX_REQUESTS: int(100),
     SERVICE_TIMEOUT_MS: int(60000),
     CIRCUIT_BREAKER_THRESHOLD: int(5),
     CIRCUIT_BREAKER_TIMEOUT: int(60000),

     SHUTDOWN_DRAIN_DELAY_MS: z.coerce.number().int().min(0).default(5000),
});

const env = loadConfig(schema, 'api-gateway');

const config = {
     ...env,
     SERVICE_NAME: require('../../package.json').name,
     IS_PROD: env.NODE_ENV === 'production',
     SERVICES: {
          USER_SERVICE_URL: env.USER_SERVICE_URL,
          SEARCH_SERVICE_URL: env.SEARCH_SERVICE_URL,
          ADMIN_SERVICE_URL: env.ADMIN_SERVICE_URL,
          NOTIFICATION_SERVICE_URL: env.NOTIFICATION_SERVICE_URL,
          BOOKING_SERVICE_URL: env.BOOKING_SERVICE_URL,
          PAYMENT_SERVICE_URL: env.PAYMENT_SERVICE_URL,
          INVENTORY_SERVICE_URL: env.INVENTORY_SERVICE_URL,
     },
};

module.exports = { config };
