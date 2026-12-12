// BUILDING the app, not RUNNING it.
//
// This file only wires up Express: middleware, routes, error handler. It does not
// connect to Kafka, start the expiry job, start the outbox relay or open a port.
// That's src/index.js's job.
//
// Why split them? Before this, src/index.js did everything, so any test that
// required the Express app also booted the whole service. Now a test can do
// `createApp()` and send requests with Supertest, in memory, with no side effects.
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { config } = require('./config'); // validates env first — exits on bad config
const { requestContextMiddleware } = require('../../shared/utils/requestContext');
const { registerHealthRoutes } = require('../../shared/utils/health');
const { corsMiddleware } = require('./middlewares/cors.middleware');
const { reqLogger } = require('./middlewares/req.middleware');
const errorHandler = require('./middlewares/error.middleware');
const bookingRoutes = require('./routes/booking.route');

/**
 * @param {object}  [opts]
 * @param {Record<string, () => any>} [opts.checks]  /readyz dependency checks
 * @param {() => boolean} [opts.isShuttingDown]      flipped by graceful shutdown
 * @param {string}  [opts.serviceName]
 */
function createApp({
     checks = {},
     isShuttingDown = () => false,
     serviceName = config.SERVICE_NAME,
} = {}) {
     const app = express();

     // FIRST: every log line after this point carries the request's correlation id.
     app.use(requestContextMiddleware);
     app.use(corsMiddleware);
     app.use(helmet({
          crossOriginOpenerPolicy: false,
          crossOriginEmbedderPolicy: false,
     }));
     app.use(reqLogger);
     app.use(express.json());
     app.use(express.urlencoded({ extended: true }));
     app.use(cookieParser());

     app.get('/', (req, res) => {
          res.send('Hello from booking-service');
     });

     // /livez: process only. /readyz: can we take bookings? The checks are passed
     // in, so tests get a health endpoint without a real Postgres/Redis/Kafka.
     registerHealthRoutes({ app, service: serviceName, checks, isShuttingDown });

     // API Routes
     app.use(bookingRoutes);

     // Error handler (must be last)
     app.use(errorHandler);

     return app;
}

module.exports = { createApp };
