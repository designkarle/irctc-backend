const { consumer } = require('../../config/kafka');
const { producer, connectProducer } = require('../../config/kafka');
const logger = require('../../config/logger');
const { KAFKA_TOPICS } = require('../../../../shared/constants/kafka-topics');
const { withDLQ } = require('../../../../shared/utils/dlqHandler');
const bookingService = require('../../services/booking.service');

/**
 * Route one parsed message to the right handler. Kept separate from start() so
 * contract tests can feed it schema-valid messages without a Kafka broker
 * (tests/contract/booking.consumer.contract.test.js).
 */
const handleMessage = async ({ topic, partition, message, parsedValue }) => {
     logger.info(`Received message on topic: ${topic}`, {
          partition,
          offset: message?.offset,
          key: message?.key?.toString(),
     });

     switch (topic) {
          case KAFKA_TOPICS.PAYMENT_SUCCESS:
               await bookingService.handlePaymentSuccess(
                    parsedValue.paymentOrderId,
                    parsedValue.gatewayPaymentId,
                    parsedValue.amount
               );
               break;

          case KAFKA_TOPICS.PAYMENT_FAILED:
               await bookingService.handlePaymentFailure(
                    parsedValue.paymentOrderId,
                    parsedValue.reason
               );
               break;

          case KAFKA_TOPICS.SCHEDULE_CANCELLED: {
               // admin-service sends { eventType, data: <schedule row>, timestamp }, so
               // the id is data.id (contracts/events.js). This used to check
               // data.scheduleId only — always undefined — so cancelling a schedule
               // never cancelled or refunded any of its bookings.
               const data = parsedValue.data || {};
               const scheduleId = parsedValue.scheduleId || parsedValue.id || data.scheduleId || data.id;
               await bookingService.handleScheduleCancelled(scheduleId);
               break;
          }

          default:
               logger.warn(`Unknown topic: ${topic}`);
     }
};

const start = async () => {
     await consumer.connect();
     await connectProducer(); // needed for DLQ publishing
     logger.info('Booking consumer connected');

     await consumer.subscribe({
          topics: [
               KAFKA_TOPICS.PAYMENT_SUCCESS,
               KAFKA_TOPICS.PAYMENT_FAILED,
               KAFKA_TOPICS.SCHEDULE_CANCELLED,
          ],
          fromBeginning: false,
     });

     await consumer.run({
          eachMessage: withDLQ(producer, KAFKA_TOPICS.DLQ_BOOKING, logger, handleMessage),
     });

     logger.info('Booking consumer running');
};

module.exports = { start, handleMessage };
