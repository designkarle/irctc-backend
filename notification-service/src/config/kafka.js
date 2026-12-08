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
          retries: 10,
          maxRetryTime: 30000,
          multiplier: 2,
     },
});

const consumer = kafka.consumer({
     groupId: 'notification-service-group',
     sessionTimeout: 30000,
     heartbeatInterval: 3000,
});

// Producer (used only for DLQ publishing)
const producer = kafka.producer({
     allowAutoTopicCreation: true,
     retry: { retries: 3 },
});

// Readiness for a consumer-only service = "am I in my consumer group, pulling
// messages?". Tracked from KafkaJS instrumentation events. On CRASH KafkaJS
// restarts the consumer itself when it can (GROUP_JOIN fires again).
let isConsumerConnected = false;
consumer.on(consumer.events.GROUP_JOIN, () => { isConsumerConnected = true; });
consumer.on(consumer.events.CRASH, () => { isConsumerConnected = false; });
consumer.on(consumer.events.DISCONNECT, () => { isConsumerConnected = false; });
consumer.on(consumer.events.STOP, () => { isConsumerConnected = false; });

/** Readiness probe. */
const isConsumerReady = () => isConsumerConnected;

let isProducerConnected = false;

const connectProducer = async () => {
     if (!isProducerConnected) {
          await producer.connect();
          isProducerConnected = true;
          logger.info('Kafka producer connected (DLQ)');
     }
};

// B7: this module used to register its own SIGTERM/SIGINT handlers that called
// process.exit(0) immediately after disconnecting — killing the process without
// letting any in-flight eachMessage handler finish, and racing whatever else the
// service still had to clean up. Shutdown ordering now belongs to index.js; this
// module just exposes the teardown primitives.

/** Stops consuming and waits for in-flight message handlers to settle. */
const disconnectConsumer = async () => {
     await consumer.disconnect();
     logger.info('Kafka consumer disconnected');
};

const disconnectProducer = async () => {
     if (isProducerConnected) {
          await producer.disconnect();
          isProducerConnected = false;
          logger.info('Kafka producer disconnected (DLQ)');
     }
};

/** Consumer first — its handlers may still need the producer for DLQ publishing. */
const disconnectAll = async () => {
     await disconnectConsumer();
     await disconnectProducer();
};

module.exports = {
     kafka,
     consumer,
     producer,
     connectProducer,
     disconnectConsumer,
     disconnectProducer,
     disconnectAll,
     isConsumerReady,
};
