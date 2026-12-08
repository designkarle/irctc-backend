// Validated once at boot — see booking-service/src/config/index.js for the rules.
const { z } = require('zod');
const { loadConfig, splitList } = require('../../../shared/utils/loadConfig');

const int = (def) => z.coerce.number().int().positive().default(def);

const schema = z.object({
     NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
     PORT: int(4003),
     LOG_LEVEL: z.enum(['error', 'warn', 'info', 'http', 'debug']).default('info'),

     // ── Backing services: REQUIRED ───────────────────────────────────────
     DATABASE_URL: z.string().min(1),
     KAFKA_BROKERS: z.string().min(1),
     KAFKA_CLIENT_ID: z.string().min(1).default('admin-service'),
     ALLOWED_ORIGINS: z.string().min(1),

     // ── Secrets ──────────────────────────────────────────────────────────
     INTERNAL_SERVICE_KEY: z.string().min(16, 'INTERNAL_SERVICE_KEY must be at least 16 chars'),

     // ─── Database connection pool (B5) ───────────────────────────────────
     // PER PROCESS. Keep (max x instances x services) < postgres max_connections.
     DB_POOL_MAX: int(10),
     DB_CONNECTION_TIMEOUT_MS: int(5000),
     DB_IDLE_TIMEOUT_MS: int(30000),
     DB_STATEMENT_TIMEOUT_MS: int(15000),

     SHUTDOWN_DRAIN_DELAY_MS: z.coerce.number().int().min(0).default(5000),
});

const env = loadConfig(schema, 'admin-service');

const config = {
     ...env,
     SERVICE_NAME: require('../../package.json').name,
     KAFKA_BROKER_LIST: splitList(env.KAFKA_BROKERS),
     IS_PROD: env.NODE_ENV === 'production',
};

module.exports = { config };
