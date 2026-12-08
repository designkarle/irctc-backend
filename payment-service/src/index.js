require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const { config } = require('./config'); // validates env first — exits on bad config
const logger = require('./config/logger');
const cookieParser = require('cookie-parser');

const { corsMiddleware } = require('./middlewares/cors.middleware');
const errorHandler = require('./middlewares/error.middleware');
const { reqLogger } = require('./middlewares/req.middleware');
const { connectProducer, disconnectProducer, isProducerReady } = require('./config/kafka');
const { installGracefulShutdown, closeHttpServer, readinessDrainStep } = require('../../shared/utils/gracefulShutdown');
const { registerHealthRoutes } = require('../../shared/utils/health');
const { requestContextMiddleware } = require('../../shared/utils/requestContext');

const prisma = require('./config/prisma');
const outbox = require('./utils/outbox');
const paymentRoutes = require('./routes/payment.route');
const webhookRoutes = require('./routes/webhook.route');

const app = express();

let shuttingDown = false;

// FIRST: every log line after this point carries the request's correlation id.
app.use(requestContextMiddleware);
app.use(corsMiddleware);
app.use(helmet({
     crossOriginOpenerPolicy: false,
     crossOriginEmbedderPolicy: false
}));
app.use(reqLogger);

// Webhook routes MUST be registered before express.json()
// because they need raw body for signature verification
app.use(webhookRoutes);

// JSON parsing for all other routes
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.get("/", (req, res) => {
     res.send("Hello from payment-service");
})

// /readyz: Postgres (payment state + outbox) and the Kafka producer (outbox relay).
registerHealthRoutes({
     app,
     service: config.SERVICE_NAME,
     isShuttingDown: () => shuttingDown,
     checks: {
          postgres: () => prisma.$queryRaw`SELECT 1`,
          kafkaProducer: () => isProducerReady(),
     },
});

// API Routes
app.use(paymentRoutes);

// Error handler (must be last)
app.use(errorHandler);

const startServer = async () => {
     try {
          // Connect eagerly (it used to connect lazily on the first publish), so
          // readiness reflects reality from the start and a broken Kafka config
          // fails the deploy instead of the first captured payment.
          await connectProducer();
          outbox.startRelay();

          const server = app.listen(config.PORT, () => {
               logger.info(
                    `${config.SERVICE_NAME} is running on port ${config.PORT}`
               );
          });

          // B7: drain the outbox before the producer goes away, so a capture that
          // just committed still gets announced rather than waiting for a restart.
          installGracefulShutdown({
               logger,
               steps: [
                    readinessDrainStep(() => { shuttingDown = true; }, config.SHUTDOWN_DRAIN_DELAY_MS),
                    { name: 'http server', fn: () => closeHttpServer(server, logger) },
                    { name: 'outbox drain', fn: () => outbox.stopRelay() },
                    { name: 'kafka producer', fn: () => disconnectProducer() },
                    { name: 'prisma', fn: () => prisma.$disconnect() },
               ],
          });

     } catch (error) {
          logger.error('Failed to start server', { err: error });
          process.exit(1);
     }
};

startServer();

module.exports = app;
