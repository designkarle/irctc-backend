const asyncHandler = require('../utils/asyncHandler');
const paymentService = require('../services/payment.service');

// Request bodies are validated by validate(...) in payment.route.js
// (see validators/payment.schema.js) before these handlers run.

exports.createPaymentOrder = asyncHandler(async (req, res) => {
     const { bookingId, amount, userId, idempotencyKey } = req.body;

     const result = await paymentService.createPaymentOrder(bookingId, amount, userId, idempotencyKey);

     res.status(201).json({ success: true, data: result });
});

exports.getPaymentOrder = asyncHandler(async (req, res) => {
     const { paymentOrderId } = req.params;

     const result = await paymentService.getPaymentOrder(paymentOrderId);

     res.status(200).json({ success: true, data: result });
});

exports.verifyAndCapturePayment = asyncHandler(async (req, res) => {
     const { paymentOrderId } = req.params;
     const { gatewayPaymentId, gatewaySignature } = req.body;

     const result = await paymentService.verifyAndCapturePayment(
          paymentOrderId,
          gatewayPaymentId,
          gatewaySignature
     );

     res.status(200).json({ success: true, data: result });
});

exports.initiateRefund = asyncHandler(async (req, res) => {
     const { paymentOrderId, amount, reason, idempotencyKey } = req.body;

     const result = await paymentService.initiateRefund(paymentOrderId, amount, reason, idempotencyKey);

     res.status(201).json({ success: true, data: result });
});
