const { Kafka, logLevel } = require('kafkajs');
const logger = require('./logger');
const { config } = require('.');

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

// Producer (for publishing BOOKING_CONFIRMED / BOOKING_CANCELLED / BOOKING_FAILED)
const producer = kafka.producer({
     allowAutoTopicCreation: true,
     transactionTimeout: 30000,
     idempotent: true,
     maxInFlightRequests: 5,
     retry: {
          retries: 5,
     },
});

let isProducerConnected = false;

// KafkaJS reconnects on its own; track the real state for /readyz.
producer.on(producer.events.DISCONNECT, () => { isProducerConnected = false; });
producer.on(producer.events.CONNECT, () => { isProducerConnected = true; });

/** Readiness probe: can we publish right now? */
const isProducerReady = () => isProducerConnected;

const connectProducer = async () => {
     if (!isProducerConnected) {
          await producer.connect();
          isProducerConnected = true;
          logger.info('Kafka producer connected');
     }
};

const disconnectProducer = async () => {
     if (isProducerConnected) {
          await producer.disconnect();
          isProducerConnected = false;
          logger.info('Kafka producer disconnected');
     }
};

// Consumer (for PAYMENT_SUCCESS, PAYMENT_FAILED)
const consumer = kafka.consumer({
     groupId: 'booking-service-group',
     sessionTimeout: 30000,
     heartbeatInterval: 3000,
});

const disconnectConsumer = async () => {
     await consumer.disconnect();
     logger.info('Kafka consumer disconnected');
};

const disconnectAll = async () => {
     await disconnectProducer();
     await disconnectConsumer();
};

module.exports = { kafka, producer, consumer, connectProducer, disconnectProducer, disconnectConsumer, disconnectAll, isProducerReady };
