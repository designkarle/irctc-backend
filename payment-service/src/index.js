// RUNNING the app. src/app.js builds Express; this file connects Kafka, starts
// the outbox relay, opens the port and installs graceful shutdown.
require('dotenv').config();
const { config } = require('./config'); // validates env first — exits on bad config
const logger = require('./config/logger');

const { connectProducer, disconnectProducer, isProducerReady } = require('./config/kafka');
const { installGracefulShutdown, closeHttpServer, readinessDrainStep } = require('../../shared/utils/gracefulShutdown');

const prisma = require('./config/prisma');
const outbox = require('./utils/outbox');
const { createApp } = require('./app');

let shuttingDown = false;

// /readyz: Postgres (payment state + outbox) and the Kafka producer (outbox relay).
const app = createApp({
     serviceName: config.SERVICE_NAME,
     isShuttingDown: () => shuttingDown,
     checks: {
          postgres: () => prisma.$queryRaw`SELECT 1`,
          kafkaProducer: () => isProducerReady(),
     },
});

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
