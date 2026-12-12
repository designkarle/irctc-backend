// RUNNING the app. src/app.js builds Express; this file prepares Elasticsearch
// indices, starts the Kafka consumer, opens the port and installs graceful shutdown.
require('dotenv').config();
const { config } = require('./config'); // validates env first — exits on bad config
const logger = require('./config/logger');
const { esClient, initIndices, recreateIndices } = require('./config/elasticsearch');

const searchConsumer = require('./kafka/consumer/search.consumer');
const { disconnectAll } = require('./config/kafka');
const { installGracefulShutdown, closeHttpServer, readinessDrainStep } = require('../../shared/utils/gracefulShutdown');
const { createApp } = require('./app');

let shuttingDown = false;

// /readyz: Elasticsearch is the only thing a search request needs.
const app = createApp({
     serviceName: config.SERVICE_NAME,
     isShuttingDown: () => shuttingDown,
     checks: {
          elasticsearch: () => esClient.ping(),
     },
});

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
