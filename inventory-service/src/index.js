// RUNNING the app. src/app.js builds Express; this file starts the Kafka
// consumer, lock-expiry job, outbox relay, HTTP port and graceful shutdown.
require('dotenv').config();
const { config } = require('./config'); // validates env first — exits on bad config
const logger = require('./config/logger');

const { disconnectProducer, disconnectConsumer, isProducerReady } = require('./config/kafka');
const { installGracefulShutdown, closeHttpServer, readinessDrainStep } = require('../../shared/utils/gracefulShutdown');

const prisma = require('./config/prisma');
const outbox = require('./utils/outbox');
const inventoryConsumer = require('./kafka/consumer/inventory.consumer');
const { startLockExpiryJob, stopLockExpiryJob } = require('./utils/lockExpiry');
const { createApp } = require('./app');

let shuttingDown = false;

// /readyz: Postgres (seat state) and the Kafka producer (availability events).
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
          await inventoryConsumer.start();
          startLockExpiryJob();
          outbox.startRelay();

          const server = app.listen(config.PORT, () => {
               logger.info(
                    `${config.SERVICE_NAME} is running on port ${config.PORT}`
               );
          });

          // B7: see shared/utils/gracefulShutdown.js for why the order matters.
          installGracefulShutdown({
               logger,
               steps: [
                    readinessDrainStep(() => { shuttingDown = true; }, config.SHUTDOWN_DRAIN_DELAY_MS),
                    { name: 'http server', fn: () => closeHttpServer(server, logger) },
                    { name: 'kafka consumer drain', fn: () => disconnectConsumer() },

                    // Awaits the running cycle: exiting mid-sweep could leave segment
                    // locks deleted but seat statuses not yet recomputed.
                    { name: 'lock expiry job', fn: () => stopLockExpiryJob() },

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
