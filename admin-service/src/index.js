// RUNNING the app. src/app.js builds Express; this file opens the port and
// installs graceful shutdown.
require('dotenv').config();
const { config } = require('./config'); // validates env first — exits on bad config
const logger = require('./config/logger');

const { disconnectProducer } = require('./config/kafka');
const { installGracefulShutdown, closeHttpServer, readinessDrainStep } = require('../../shared/utils/gracefulShutdown');
const prisma = require('./config/prisma');
const { createApp } = require('./app');

let shuttingDown = false;

// /readyz: Postgres only. Reads (stations, trains, schedules) don't need Kafka,
// so a Kafka outage shouldn't pull the whole admin API out of rotation. Publish
// failures are handled per write in services/.
const app = createApp({
     serviceName: config.SERVICE_NAME,
     isShuttingDown: () => shuttingDown,
     checks: {
          postgres: () => prisma.$queryRaw`SELECT 1`,
     },
});

const startServer = async () => {
     try {
          const server = app.listen(config.PORT, () => {
               logger.info(
                    `${config.SERVICE_NAME} is running on port ${config.PORT}`
               );
          });

          // B7: ordered teardown instead of nesting everything inside server.close.
          installGracefulShutdown({
               logger,
               steps: [
                    readinessDrainStep(() => { shuttingDown = true; }, config.SHUTDOWN_DRAIN_DELAY_MS),
                    { name: 'http server', fn: () => closeHttpServer(server, logger) },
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
