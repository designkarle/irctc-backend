// BUILDING the app, not RUNNING it. No Kafka, no outbox relay, no port — see
// src/index.js. Tests call createApp() and talk to it with Supertest.
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { config } = require('./config'); // validates env first — exits on bad config
const { requestContextMiddleware } = require('../../shared/utils/requestContext');
const { registerHealthRoutes } = require('../../shared/utils/health');
const { corsMiddleware } = require('./middlewares/cors.middleware');
const { reqLogger } = require('./middlewares/req.middleware');
const errorHandler = require('./middlewares/error.middleware');
const paymentRoutes = require('./routes/payment.route');
const webhookRoutes = require('./routes/webhook.route');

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

     // Webhook routes MUST be registered before express.json()
     // because they need raw body for signature verification
     app.use(webhookRoutes);

     // JSON parsing for all other routes
     app.use(express.json());
     app.use(express.urlencoded({ extended: true }));
     app.use(cookieParser());

     app.get('/', (req, res) => {
          res.send('Hello from payment-service');
     });

     registerHealthRoutes({ app, service: serviceName, checks, isShuttingDown });

     // API Routes
     app.use(paymentRoutes);

     // Error handler (must be last)
     app.use(errorHandler);

     return app;
}

module.exports = { createApp };
