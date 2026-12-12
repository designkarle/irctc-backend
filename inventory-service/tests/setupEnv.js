// Runs before every test file. Provide a complete, fake, safe environment so the
// config schema (src/config/index.js) loads. `??=` = only set if not already set:
// integration tests override DATABASE_URL with a real container URL.
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';
process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test';
process.env.KAFKA_BROKERS ??= 'localhost:9093';
process.env.ALLOWED_ORIGINS ??= 'http://localhost:3000';
process.env.INTERNAL_SERVICE_KEY ??= 'test-internal-key-123456';
