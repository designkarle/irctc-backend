require('dotenv').config();
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const { config } = require('./config'); // validates env first — exits on bad config
const logger = require('./config/logger');
const { esClient, initIndices, recreateIndices } = require('./config/elasticsearch');

const { corsMiddleware } = require('./middlewares/cors.middleware');
const errorHandler = require('./middlewares/error.middleware');
const { reqLogger } = require('./middlewares/req.middleware');

const searchRoutes = require('./routes/search.route');
const searchConsumer = require('./kafka/consumer/search.consumer');
const { disconnectAll } = require('./config/kafka');
const { installGracefulShutdown, closeHttpServer, readinessDrainStep } = require('../../shared/utils/gracefulShutdown');
const { registerHealthRoutes } = require('../../shared/utils/health');
const { requestContextMiddleware } = require('../../shared/utils/requestContext');

const app = express();

let shuttingDown = false;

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
               imgSrc: ["'self'", "data:"],
               connectSrc: ["'self'"],
          },
     },
}));
app.use(reqLogger);
app.use(express.json());
app.use(cookieParser());

// Serve frontend static files
app.use(express.static(path.join(__dirname, '..', 'public')));

// /readyz: Elasticsearch is the only thing a search request needs.
registerHealthRoutes({
     app,
     service: config.SERVICE_NAME,
     isShuttingDown: () => shuttingDown,
     checks: {
          elasticsearch: () => esClient.ping(),
     },
});

// Mount search routes at root (gateway strips first path segment)
app.use(searchRoutes);

app.use(errorHandler);

const startServer = async () => {
     if (config.ES_RECREATE_INDICES) {
          await recreateIndices();
     } else {
          await initIndices();
     }
     await searchConsumer.start();

     const server = app.listen(config.PORT, () => {
          logger.info(`${config.SERVICE_NAME} running on port ${config.PORT}`);
     });

     // B7: Kafka teardown used to be nested inside the server.close callback, so a
     // lingering keep-alive connection meant the consumer was never drained. That
     // matters more here now that handlers rethrow (B6): an abandoned in-flight
     // message with a committed offset is a permanently missed index update.
     installGracefulShutdown({
          logger,
          steps: [
               readinessDrainStep(() => { shuttingDown = true; }, config.SHUTDOWN_DRAIN_DELAY_MS),
               { name: 'http server', fn: () => closeHttpServer(server, logger) },
               { name: 'kafka drain', fn: () => disconnectAll() },
          ],
     });
};

startServer().catch((error) => {
     logger.error('Failed to start server', { err: error });
     process.exit(1);
});
