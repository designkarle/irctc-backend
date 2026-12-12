// BUILDING the app, not RUNNING it. No index creation, no Kafka consumer, no
// port — see src/index.js.
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const { config } = require('./config'); // validates env first — exits on bad config
const { requestContextMiddleware } = require('../../shared/utils/requestContext');
const { registerHealthRoutes } = require('../../shared/utils/health');
const { corsMiddleware } = require('./middlewares/cors.middleware');
const { reqLogger } = require('./middlewares/req.middleware');
const errorHandler = require('./middlewares/error.middleware');
const searchRoutes = require('./routes/search.route');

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
          contentSecurityPolicy: {
               directives: {
                    defaultSrc: ["'self'"],
                    scriptSrc: ["'self'", "'unsafe-inline'"],
                    styleSrc: ["'self'", "'unsafe-inline'"],
                    imgSrc: ["'self'", 'data:'],
                    connectSrc: ["'self'"],
               },
          },
     }));
     app.use(reqLogger);
     app.use(express.json());
     app.use(cookieParser());

     // Serve frontend static files
     app.use(express.static(path.join(__dirname, '..', 'public')));

     registerHealthRoutes({ app, service: serviceName, checks, isShuttingDown });

     // Mount search routes at root (gateway strips first path segment)
     app.use(searchRoutes);

     app.use(errorHandler);

     return app;
}

module.exports = { createApp };
