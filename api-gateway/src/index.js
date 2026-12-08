require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { config } = require('./config'); // validates env first — exits on bad config
const logger = require('./config/logger');
const errorHandler = require('./middlewares/error.middleware');
const { notFound } = require('./middlewares/notFound.middleware');
const { reqLogger } = require('./middlewares/req.middleware');
const { corsMiddleware } = require('./middlewares/cors.middleware');
const { installGracefulShutdown, closeHttpServer, readinessDrainStep } = require('../../shared/utils/gracefulShutdown');
const { registerHealthRoutes } = require('../../shared/utils/health');
const { requestContextMiddleware } = require('../../shared/utils/requestContext');
const { RedisClient } = require('./config/redis');
const routes = require('./routes');
const app = express();

let shuttingDown = false;

// FIRST: the gateway is where a request's correlation id is born (or adopted
// from the client). It's written back onto req.headers so the proxy forwards it
// to every downstream service, and returned to the client as x-request-id.
app.use(requestContextMiddleware);
app.use(corsMiddleware);
app.use(helmet({
     crossOriginOpenerPolicy: false,
     crossOriginEmbedderPolicy: false,
}));
app.use(reqLogger);

// Skip JSON parsing for Razorpay webhook — signature verification needs raw bytes
app.use((req, res, next) => {
     if (req.path === '/api/payments/webhooks/razorpay') {
          return express.raw({ type: 'application/json', limit: '10mb' })(req, res, next);
     }
     express.json({ limit: '10mb' })(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// /readyz has NO hard dependency checks, deliberately:
//   - Redis: the rate limiter FAILS OPEN to an in-process limiter when Redis is
//     down (see FAILURE-MODES.md). If readiness required Redis, a Redis blip would
//     pull EVERY gateway instance out of the load balancer — a full outage caused
//     by a protective feature. So Redis is reported, but doesn't gate readiness.
//   - Downstream services: if booking is down, the gateway can still serve search
//     and login. Circuit breakers handle downstream failures, not health checks.
registerHealthRoutes({
     app,
     service: config.SERVICE_NAME,
     isShuttingDown: () => shuttingDown,
     softChecks: {
          redis: () => RedisClient.getInstance().ping(),
     },
});

app.use('/api', routes);

app.use(notFound);
app.use(errorHandler);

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

module.exports = app;
