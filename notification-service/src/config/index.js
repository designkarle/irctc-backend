// Validated once at boot — see booking-service/src/config/index.js for the rules.
const { z } = require('zod');
const { loadConfig, splitList } = require('../../../shared/utils/loadConfig');

const int = (def) => z.coerce.number().int().positive().default(def);

const schema = z.object({
     NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
     // No public API: this port serves ONLY /livez and /readyz for the orchestrator.
     PORT: int(4004),
     LOG_LEVEL: z.enum(['error', 'warn', 'info', 'http', 'debug']).default('info'),

     // ── Backing services: REQUIRED ───────────────────────────────────────
     KAFKA_BROKERS: z.string().min(1),
     KAFKA_CLIENT_ID: z.string().min(1).default('notification-service'),

     // ── Email ────────────────────────────────────────────────────────────
     SENDGRID_API_KEY: z.string().min(1),
     MAIL_SEND: z.string().min(3), // sender address (verified in SendGrid)
     FRONTEND_URL: z.url(),

     SHUTDOWN_DRAIN_DELAY_MS: z.coerce.number().int().min(0).default(5000),
});

const env = loadConfig(schema, 'notification-service');

const config = {
     ...env,
     SERVICE_NAME: require('../../package.json').name,
     KAFKA_BROKER_LIST: splitList(env.KAFKA_BROKERS),
     IS_PROD: env.NODE_ENV === 'production',
};

module.exports = { config };
