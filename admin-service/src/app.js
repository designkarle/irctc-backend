// BUILDING the app, not RUNNING it. No port, no shutdown hooks — see src/index.js.
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { config } = require('./config'); // validates env first — exits on bad config
const { requestContextMiddleware } = require('../../shared/utils/requestContext');
const { registerHealthRoutes } = require('../../shared/utils/health');
const { corsMiddleware } = require('./middlewares/cors.middleware');
const { reqLogger } = require('./middlewares/req.middleware');
const errorHandler = require('./middlewares/error.middleware');
const stationRoutes = require('./routes/station.route');
const trainRoutes = require('./routes/train.route');
const scheduleRoutes = require('./routes/schedule.route');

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
     // One structured line per request (method, path, status, duration, requestId).
     app.use(reqLogger);
     app.use(express.json());
     app.use(express.urlencoded({ extended: true }));
     app.use(cookieParser());

     app.get('/', (req, res) => {
          res.send('Hello from index.js of admin-service');
     });

     registerHealthRoutes({ app, service: serviceName, checks, isShuttingDown });

     // API Routes - All protected by auth middleware
     app.use('/stations', stationRoutes);
     app.use('/trains', trainRoutes);
     app.use('/schedules', scheduleRoutes);

     // Error handler (must be last)
     app.use(errorHandler);

     return app;
}

module.exports = { createApp };
