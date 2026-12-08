require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const { config } = require('./config'); // validates env first — exits on bad config
const logger = require('./config/logger');
const cookieParser = require('cookie-parser');
// Routes
const stationRoutes = require('./routes/station.route');
const trainRoutes = require('./routes/train.route');
const scheduleRoutes = require('./routes/schedule.route');

// Middlewares
const { corsMiddleware } = require('./middlewares/cors.middleware');
const errorHandler = require('./middlewares/error.middleware');
const { reqLogger } = require('./middlewares/req.middleware');
const { disconnectProducer } = require('./config/kafka');
const { installGracefulShutdown, closeHttpServer, readinessDrainStep } = require('../../shared/utils/gracefulShutdown');
const { registerHealthRoutes } = require('../../shared/utils/health');
const { requestContextMiddleware } = require('../../shared/utils/requestContext');
const prisma = require('./config/prisma');

const app = express();

let shuttingDown = false;

// FIRST: every log line after this point carries the request's correlation id.
app.use(requestContextMiddleware);
app.use(corsMiddleware);
app.use(helmet({
     crossOriginOpenerPolicy: false,
     crossOriginEmbedderPolicy: false
}));
// One structured line per request (method, path, status, duration, requestId).
// The old extra middleware here logged every request a second time.
app.use(reqLogger);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.get("/", (req, res) => {
     res.send("Hello from index.js of admin-service");
})

// /readyz: Postgres only. Reads (stations, trains, schedules) don't need Kafka,
// so a Kafka outage shouldn't pull the whole admin API out of rotation. Publish
// failures are handled per write in services/.
registerHealthRoutes({
     app,
     service: config.SERVICE_NAME,
     isShuttingDown: () => shuttingDown,
     checks: {
          postgres: () => prisma.$queryRaw`SELECT 1`,
     },
});

// API Routes - All protected by auth middleware
app.use("/stations", stationRoutes);
app.use("/trains", trainRoutes);
app.use("/schedules", scheduleRoutes);

// Error handler (must be last)
app.use(errorHandler);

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

module.exports = app;
