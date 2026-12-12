// Set the testing environment
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';

// Database configuration
process.env.DATABASE_URL ??=
    'postgresql://test:test@localhost:5432/booking_test';

// Redis configuration
process.env.REDIS_URL ??=
    'redis://localhost:6379';

// Kafka configuration
process.env.KAFKA_BROKERS ??=
    'localhost:9092';

// CORS configuration
process.env.ALLOWED_ORIGINS ??=
    'http://localhost:3000';

// Internal service URLs
process.env.INVENTORY_SERVICE_URL ??=
    'http://localhost:4002';

process.env.PAYMENT_SERVICE_URL ??=
    'http://localhost:4003';

process.env.USER_SERVICE_URL ??=
    'http://localhost:4001';

process.env.ADMIN_SERVICE_URL ??=
    'http://localhost:4004';

// Internal authentication
process.env.INTERNAL_SERVICE_KEY ??=
    'test-internal-service-key-123456';