require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const { config } = require('./config'); // validates env first — exits on bad config
const logger = require('./config/logger');
const cookieParser = require('cookie-parser');

const { corsMiddleware } = require('./middlewares/cors.middleware');
const errorHandler = require('./middlewares/error.middleware');
const { reqLogger } = require('./middlewares/req.middleware');
const { disconnectProducer, disconnectConsumer, isProducerReady } = require('./config/kafka');
const { installGracefulShutdown, closeHttpServer, readinessDrainStep } = require('../../shared/utils/gracefulShutdown');
const { registerHealthRoutes } = require('../../shared/utils/health');
const { requestContextMiddleware } = require('../../shared/utils/requestContext');

const prisma = require('./config/prisma');
const outbox = require('./utils/outbox');
const inventoryRoutes = require('./routes/inventory.route');
const inventoryConsumer = require('./kafka/consumer/inventory.consumer');
const { startLockExpiryJob, stopLockExpiryJob } = require('./utils/lockExpiry');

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
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.get("/", (req, res) => {
     res.send("Hello from inventory-service");
})

// /readyz: Postgres (seat state) and the Kafka producer (availability events).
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
app.use(inventoryRoutes);

// Error handler
app.use(errorHandler);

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

module.exports = app;
