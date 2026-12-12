// BUILDING the app, not RUNNING it. No Kafka consumer, no lock-expiry job, no
// outbox relay, no port — see src/index.js.
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { config } = require('./config'); // validates env first — exits on bad config
const { requestContextMiddleware } = require('../../shared/utils/requestContext');
const { registerHealthRoutes } = require('../../shared/utils/health');
const { corsMiddleware } = require('./middlewares/cors.middleware');
const { reqLogger } = require('./middlewares/req.middleware');
const errorHandler = require('./middlewares/error.middleware');
const inventoryRoutes = require('./routes/inventory.route');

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
          res.send('Hello from inventory-service');
     });

     registerHealthRoutes({ app, service: serviceName, checks, isShuttingDown });

     // API Routes
     app.use(inventoryRoutes);

     // Error handler
     app.use(errorHandler);

     return app;
}

module.exports = { createApp };
