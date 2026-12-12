// RUNNING the app. src/app.js builds Express; this file opens the port and
// installs graceful shutdown and the process-level error handlers.
require('dotenv').config();
const { config } = require('./config'); // validates env first — exits on bad config
const logger = require('./config/logger');
const { installGracefulShutdown, closeHttpServer, readinessDrainStep } = require('../../shared/utils/gracefulShutdown');
const { RedisClient } = require('./config/redis');
const { createApp } = require('./app');

let shuttingDown = false;

const app = createApp({
     serviceName: config.SERVICE_NAME,
     isShuttingDown: () => shuttingDown,
     softChecks: {
          redis: () => RedisClient.getInstance().ping(),
     },
});

const server = app.listen(config.PORT, () => {
     logger.info(`🚀 API Gateway running on port ${config.PORT} in ${config.NODE_ENV} mode`);
});

// B7: the old handler could hang forever on a keep-alive connection, since
// server.close() waits for every socket to close on its own.
const { shutdown } = installGracefulShutdown({
     logger,
     steps: [
          readinessDrainStep(() => { shuttingDown = true; }, config.SHUTDOWN_DRAIN_DELAY_MS),
          { name: 'http server', fn: () => closeHttpServer(server, logger) },
          { name: 'redis', fn: () => RedisClient.closeConnection() },
     ],
});

process.on('unhandledRejection', (err) => {
     // This used to call server.close() + process.exit(1), taking down the SINGLE
     // entrypoint to the entire system over one stray rejection — and the async
     // middleware in the proxy and rate-limiter paths makes those entirely possible.
     // An unhandled rejection is a bug to fix, not a reason to drop all traffic.
     logger.error('Unhandled Rejection — continuing', { err });
});

process.on('uncaughtException', (err) => {
     // An uncaught exception genuinely leaves the process in an unknown state, so
     // here exiting IS correct — but go through the graceful path so in-flight
     // requests get a chance to finish. (Called directly rather than via
     // process.kill(pid, 'SIGTERM'), which on Windows kills without running handlers.)
     logger.error('Uncaught Exception — shutting down', { err });
     shutdown('uncaughtException');
});
