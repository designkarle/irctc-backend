// Validated once at boot — see booking-service/src/config/index.js for the rules.
const { z } = require('zod');
const { loadConfig, splitList } = require('../../../shared/utils/loadConfig');

const int = (def) => z.coerce.number().int().positive().default(def);

const schema = z.object({
     NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
     PORT: int(4002),
     LOG_LEVEL: z.enum(['error', 'warn', 'info', 'http', 'debug']).default('info'),

     // ── Backing services: REQUIRED ───────────────────────────────────────
     ELASTICSEARCH_URL: z.url(),
     KAFKA_BROKERS: z.string().min(1),
     KAFKA_CLIENT_ID: z.string().min(1).default('search-service'),
     ALLOWED_ORIGINS: z.string().min(1),

     // DANGER: drops and rebuilds every index on boot. Dev convenience only —
     // with 3 instances in production each boot would wipe the others' data.
     ES_RECREATE_INDICES: z.stringbool().default(false),

     SHUTDOWN_DRAIN_DELAY_MS: z.coerce.number().int().min(0).default(5000),
}).refine((c) => !(c.NODE_ENV === 'production' && c.ES_RECREATE_INDICES), {
     message: 'must not be true in production (it wipes the search indices on every boot)',
     path: ['ES_RECREATE_INDICES'],
});

const env = loadConfig(schema, 'search-service');

const config = {
     ...env,
     SERVICE_NAME: require('../../package.json').name,
     KAFKA_BROKER_LIST: splitList(env.KAFKA_BROKERS),
     IS_PROD: env.NODE_ENV === 'production',
};

module.exports = { config };
