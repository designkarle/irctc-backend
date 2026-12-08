const { Kafka, logLevel } = require('kafkajs');
const logger = require('./logger');
const { config } = require('.');

const kafka = new Kafka({
     clientId: config.KAFKA_CLIENT_ID,
     // A list, not one host: on Amazon MSK there are 2-3 brokers for HA, and the
     // client should know all of them. No 'localhost' fallback — see config/index.js.
     brokers: config.KAFKA_BROKER_LIST,
     logLevel: logLevel.ERROR,
     retry: { initialRetryTime: 300, retries: 8, maxRetryTime: 30000 },
});

const consumer = kafka.consumer({
     groupId: 'search-service-group-v2',
     sessionTimeout: 30000,
     heartbeatInterval: 3000,
});

// Producer (used only for DLQ publishing)
const producer = kafka.producer({
     allowAutoTopicCreation: true,
     retry: { retries: 3 },
});

let isProducerConnected = false;

const connectProducer = async () => {
     if (!isProducerConnected) {
          await producer.connect();
          isProducerConnected = true;
          logger.info('Kafka producer connected (DLQ)');
     }
};

const disconnectAll = async () => {
     await consumer.disconnect();
     if (isProducerConnected) {
          await producer.disconnect();
          isProducerConnected = false;
     }
     logger.info('Kafka consumer disconnected');
};

module.exports = { kafka, consumer, producer, connectProducer, disconnectAll };
