const { Kafka, logLevel } = require('kafkajs');
const logger = require('./logger');
const {config} = require('.');
const kafka = new Kafka({
     clientId: config.KAFKA_CLIENT_ID,
     // A list, not one host: on Amazon MSK there are 2-3 brokers for HA, and the
     // client should know all of them. No 'localhost' fallback — see config/index.js.
     brokers: config.KAFKA_BROKER_LIST,
     logLevel: logLevel.ERROR,
     retry: {
          initialRetryTime: 300,
          retries: 8,
          maxRetryTime: 30000,
     },
});

const producer = kafka.producer({
     allowAutoTopicCreation: true,
     transactionTimeout: 30000,
     idempotent: true, 
     maxInFlightRequests: 5,
     retry: {
          retries: 5,
     },
});

let isConnected = false;

// KafkaJS reconnects on its own; track the real state for /readyz.
producer.on(producer.events.DISCONNECT, () => { isConnected = false; });
producer.on(producer.events.CONNECT, () => { isConnected = true; });

/** Readiness probe: can we publish right now? */
const isProducerReady = () => isConnected;

const connectProducer = async () => {
     if (!isConnected) {
          await producer.connect();
          isConnected = true;
          logger.info('Kafka producer connected');
     }
};

const disconnectProducer = async () => {
     if (isConnected) {
          await producer.disconnect();
          isConnected = false;
          logger.info('Kafka producer disconnected');
     }
};

module.exports = { kafka, producer, connectProducer, disconnectProducer, isProducerReady };