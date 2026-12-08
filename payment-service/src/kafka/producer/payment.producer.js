const { producer, connectProducer } = require('../../config/kafka');
const logger = require('../../config/logger');
const { KAFKA_TOPICS } = require('../../../../shared/constants/kafka-topics');
const { kafkaHeaders } = require('../../../../shared/utils/requestContext');

class PaymentProducer {
     constructor() { this.isInitialized = false; }

     async initialize() {
          if (!this.isInitialized) {
               await connectProducer();
               this.isInitialized = true;
          }
     }

     // headers: correlation id. The outbox relay passes the stored ones; direct calls
     // pick up the current request's id.
     async sendMessage(topic, key, value, headers = kafkaHeaders()) {
          try {
               await this.initialize();
               const result = await producer.send({
                    topic,
                    messages: [{
                         key: key || `${topic}-${Date.now()}`,
                         value: JSON.stringify(value),
                         headers,
                         timestamp: Date.now().toString(),
                    }],
               });
               logger.info(`Message sent to topic: ${topic}`, {
                    key,
                    partition: result[0].partition,
                    offset: result[0].offset,
               });
               return result;
          } catch (error) {
               logger.error(`Failed to send message to topic: ${topic}`, {
                    error: error.message,
                    key,
               });
               throw error;
          }
     }

     async publishPaymentSuccess(paymentOrderId, bookingId, gatewayPaymentId, amount) {
          return this.sendMessage(
               KAFKA_TOPICS.PAYMENT_SUCCESS,
               `payment-${paymentOrderId}`,
               {
                    paymentOrderId,
                    bookingId,
                    gatewayPaymentId,
                    amount,
                    capturedAt: new Date().toISOString(),
               }
          );
     }

     async publishPaymentFailed(paymentOrderId, bookingId, reason) {
          return this.sendMessage(
               KAFKA_TOPICS.PAYMENT_FAILED,
               `payment-${paymentOrderId}`,
               {
                    paymentOrderId,
                    bookingId,
                    reason,
                    failedAt: new Date().toISOString(),
               }
          );
     }
}

module.exports = new PaymentProducer();
