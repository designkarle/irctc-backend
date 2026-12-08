const express = require('express');
const { getUserContext } = require('../middlewares/getUserContext.middleware');
const { validate } = require('../middlewares/validate.middleware');
const {
     createBookingSchema,
     listBookingsQuerySchema,
     verifyPaymentSchema,
} = require('../validators/booking.schema');
const {
     createBooking,
     getBooking,
     getUserBookings,
     cancelBooking,
     verifyPayment,
} = require('../controllers/booking.controller');

const router = express.Router();

// All booking routes require authentication (user context from gateway)
router.post('/bookings', getUserContext, validate(createBookingSchema), createBooking);
router.get('/bookings', getUserContext, validate(listBookingsQuerySchema, 'query'), getUserBookings);
router.get('/bookings/:bookingId', getUserContext, getBooking);
router.post('/bookings/:bookingId/verify-payment', getUserContext, validate(verifyPaymentSchema), verifyPayment);
router.post('/bookings/:bookingId/cancel', getUserContext, cancelBooking);

module.exports = router;
