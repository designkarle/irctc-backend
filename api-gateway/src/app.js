// BUILDING the app, not RUNNING it. No port, no process handlers — see src/index.js.
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { config } = require('./config'); // validates env first — exits on bad config
const { requestContextMiddleware } = require('../../shared/utils/requestContext');
const { registerHealthRoutes } = require('../../shared/utils/health');
const errorHandler = require('./middlewares/error.middleware');
const { notFound } = require('./middlewares/notFound.middleware');
const { reqLogger } = require('./middlewares/req.middleware');
const { corsMiddleware } = require('./middlewares/cors.middleware');
const routes = require('./routes');

/**
 * @param {object} [opts]
 * @param {Record<string, () => any>} [opts.softChecks]  reported by /readyz, never fail it
 * @param {() => boolean} [opts.isShuttingDown]
 * @param {string} [opts.serviceName]
 */
function createApp({
     softChecks = {},
     isShuttingDown = () => false,
     serviceName = config.SERVICE_NAME,
} = {}) {
     const app = express();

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
     registerHealthRoutes({ app, service: serviceName, isShuttingDown, softChecks });

     app.use('/api', routes);

     app.use(notFound);
     app.use(errorHandler);

     return app;
}

module.exports = { createApp };
