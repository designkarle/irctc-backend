// BUILDING the app, not RUNNING it. No port, no shutdown hooks — see src/index.js.
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const { config } = require('./config'); // validates env first — exits on bad config
const { requestContextMiddleware } = require('../../shared/utils/requestContext');
const { registerHealthRoutes } = require('../../shared/utils/health');
const { corsMiddleware } = require('./middlewares/cors.middleware');
const { reqLogger } = require('./middlewares/req.middleware');
const errorHandler = require('./middlewares/error.middleware');
const authRoutes = require('./routes/auth.route');
const userRoutes = require('./routes/user.route');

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
     app.use(cookieParser());

     registerHealthRoutes({ app, service: serviceName, checks, isShuttingDown });

     app.use('/auth', authRoutes);
     app.use('/user', userRoutes);

     app.get('/', (req, res) => {
          res.send('Hello from index.js of user-service');
     });

     app.use(errorHandler);

     return app;
}

module.exports = { createApp };
