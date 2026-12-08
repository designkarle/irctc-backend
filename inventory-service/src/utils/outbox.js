const prisma = require('../config/prisma');
const logger = require('../config/logger');
const producer = require('../kafka/producer/inventory.producer');
const { createOutbox } = require('../../../shared/utils/outbox');

/**
 * B1: this service's transactional outbox.
 *
 * Use `enqueue(tx, { topic, key, payload })` from INSIDE a prisma.$transaction so
 * the event and the state change commit together. The relay publishes queued rows
 * through the existing producer, so retry/backoff semantics there still apply.
 */
const outbox = createOutbox({
     prisma,
     logger,
     sendMessage: (topic, key, payload, headers) => producer.sendMessage(topic, key, payload, headers),
});

module.exports = outbox;
