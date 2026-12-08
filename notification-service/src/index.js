require('dotenv').config();
const express = require('express');
const { config } = require('./config'); // validates env first — exits on bad config
const emailConsumer = require('./kafka/consumer/email.consumer');
const logger = require('./config/logger');
const { disconnectAll, isConsumerReady } = require('./config/kafka');
const { installGracefulShutdown, closeHttpServer, readinessDrainStep } = require('../../shared/utils/gracefulShutdown');
const { registerHealthRoutes } = require('../../shared/utils/health');

let shuttingDown = false;

// This service has no HTTP API — it only consumes Kafka. But the orchestrator
// still needs to ask "are you alive?" and "are you ready?", so a tiny express app
// serves ONLY /livez and /readyz. Nothing else is mounted here, on purpose.
const healthApp = express();
registerHealthRoutes({
     app: healthApp,
     service: config.SERVICE_NAME,
     isShuttingDown: () => shuttingDown,
     checks: {
          kafkaConsumer: () => isConsumerReady(),
     },
});

let shutdownApi = null;

async function startNotificationService() {
     try {
          logger.info('Starting Notification Service...');

          // Required env vars are validated in config/index.js at require time.

          const server = healthApp.listen(config.PORT, () => {
               logger.info(`Health endpoints on port ${config.PORT} (/livez, /readyz)`);
          });

          await emailConsumer.start();

          // B7: this service had NO drain at all — config/kafka.js registered a signal
          // handler that disconnected and immediately process.exit(0)'d, abandoning any
          // email currently being sent. Since notification-service is the last hop for
          // ticket confirmations, a dropped in-flight message is a customer who paid
          // and never heard back.
          shutdownApi = installGracefulShutdown({
               logger,
               steps: [
                    readinessDrainStep(() => { shuttingDown = true; }, config.SHUTDOWN_DRAIN_DELAY_MS),
                    // Consumer first (lets the in-flight email finish), then the DLQ producer.
                    { name: 'kafka drain', fn: () => disconnectAll() },
                    { name: 'health server', fn: () => closeHttpServer(server, logger) },
               ],
          });

          logger.info('✅ Notification Service started successfully');
          logger.info('Service is ready to process notifications');

     } catch (error) {
          logger.error('Failed to start Notification Service', { err: error });
          process.exit(1);
     }
}

process.on('unhandledRejection', (reason) => {
     logger.error('Unhandled Rejection', { err: reason instanceof Error ? reason : new Error(String(reason)) });
});

process.on('uncaughtException', (error) => {
     // The process is in an unknown state, so exiting is right — but through the
     // graceful path, so the email being sent right now gets a chance to finish
     // instead of a bare process.exit().
     logger.error('Uncaught Exception — shutting down', { err: error });
     if (shutdownApi) shutdownApi.shutdown('uncaughtException');
     else process.exit(1);
});

startNotificationService();
