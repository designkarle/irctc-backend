/**
 * Logger — identical in every service (shared/ can't hold it: winston lives in
 * each service's node_modules, and shared/ uses Node built-ins only).
 *
 *   production  → one JSON object per line on stdout (12-factor XI). CloudWatch /
 *                 Loki can filter by any field: { $.bookingId = "..." }.
 *   development → coloured, human-readable, and still shows every metadata field.
 *
 * The old printf format printed only timestamp/level/service/message, silently
 * dropping every `{ error, bookingId, ... }` object the code attached.
 */
const winston = require('winston');
const { config } = require('.');
const { getRequestId } = require('../../../shared/utils/requestContext');

// Adds the current request's correlation id (if any) to every log line.
const addRequestId = winston.format((info) => {
     const requestId = getRequestId();
     if (requestId && !info.requestId) info.requestId = requestId;
     return info;
});

// Never let these reach a log line, whoever passes them, at any nesting depth.
const REDACT = new Set([
     'password', 'confirmpassword', 'hashedpassword', 'otp', 'token', 'idtoken',
     'accesstoken', 'refreshtoken', 'authorization', 'cookie', 'set-cookie',
     'razorpay_signature', 'razorpaysignature', 'gatewaysignature',
     'x-internal-service-key', 'internal_service_key',
]);
const MAX_DEPTH = 5;

const serializeError = (err) => ({
     name: err.name,
     message: err.message,
     ...(err.code !== undefined && { code: err.code }),
     ...(err.statusCode !== undefined && { statusCode: err.statusCode }),
     stack: err.stack,
});

// Returns a redacted COPY — never mutate the caller's objects (e.g. the headers
// object about to be sent on an outgoing request).
function sanitize(value, depth = 0) {
     if (value instanceof Error) return serializeError(value);
     if (value === null || typeof value !== 'object' || depth >= MAX_DEPTH) return value;
     if (Buffer.isBuffer(value)) return `[Buffer ${value.length} bytes]`;
     if (Array.isArray(value)) return value.map((v) => sanitize(v, depth + 1));
     if (value instanceof Date) return value;

     const out = {};
     for (const [k, v] of Object.entries(value)) {
          out[k] = REDACT.has(k.toLowerCase()) ? '[REDACTED]' : sanitize(v, depth + 1);
     }
     return out;
}

const sanitizeMeta = winston.format((info) => {
     for (const key of Object.keys(info)) {
          if (key === 'level' || key === 'message') continue;
          info[key] = REDACT.has(key.toLowerCase()) ? '[REDACTED]' : sanitize(info[key]);
     }
     return info;
});

const jsonFormat = winston.format.combine(
     winston.format.errors({ stack: true }), // logger.error(err) → { message, stack }
     addRequestId(),
     sanitizeMeta(),
     winston.format.timestamp(),
     winston.format.json()
);

const prettyFormat = winston.format.combine(
     winston.format.errors({ stack: true }),
     addRequestId(),
     sanitizeMeta(),
     winston.format.timestamp({ format: 'HH:mm:ss' }),
     winston.format.colorize(),
     winston.format.printf(({ level, message, timestamp, service, env, requestId, stack, ...meta }) => {
          const rid = requestId ? ` [${String(requestId).slice(0, 8)}]` : '';
          // Print an attached error's stack on its own lines, not as an escaped string.
          if (meta.err && typeof meta.err === 'object' && meta.err.stack && !stack) {
               const { stack: errStack, ...errRest } = meta.err;
               meta.err = errRest;
               stack = errStack;
          }
          const extra = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
          const text = typeof message === 'string' ? message : JSON.stringify(message);
          return `${timestamp} ${level} [${service}]${rid}: ${text}${extra}${stack ? `\n${stack}` : ''}`;
     })
);

const logger = winston.createLogger({
     level: config.LOG_LEVEL,
     defaultMeta: { service: config.SERVICE_NAME, env: config.NODE_ENV },
     format: config.IS_PROD ? jsonFormat : prettyFormat,
     transports: [new winston.transports.Console()],
});

module.exports = logger;
