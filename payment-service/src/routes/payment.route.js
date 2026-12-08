const express = require('express');
const { internalAuth } = require('../middlewares/internalAuth.middleware');
const { validate } = require('../middlewares/validate.middleware');
const { createPaymentOrderSchema, verifyPaymentSchema, refundSchema } = require('../validators/payment.schema');
const {
     createPaymentOrder,
     getPaymentOrder,
     verifyAndCapturePayment,
     initiateRefund,
} = require('../controllers/payment.controller');

const router = express.Router();

// Internal routes (called by booking-service)
router.post('/orders', internalAuth, validate(createPaymentOrderSchema), createPaymentOrder);
router.get('/orders/:paymentOrderId', internalAuth, getPaymentOrder);
router.post('/orders/:paymentOrderId/verify', internalAuth, validate(verifyPaymentSchema), verifyAndCapturePayment);
router.post('/refunds', internalAuth, validate(refundSchema), initiateRefund);

module.exports = router;
