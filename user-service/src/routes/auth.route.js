const express = require('express');
const router = express.Router();
const { validate } = require('../middlewares/validate.middleware');
const { sendOtpSchema, verifyOtpSchema, loginSchema, googleAuthSchema } = require('../validators/auth.schema');
const {sendOTP, verifyOTP, login, rotateRefreshToken, verifyGoogleIdToken} = require('../controllers/auth.controller');

router.post("/send-otp", validate(sendOtpSchema), sendOTP);
router.post("/verify-otp", validate(verifyOtpSchema), verifyOTP);
router.post("/login", validate(loginSchema), login);
router.post("/refresh", rotateRefreshToken);
router.post("/google-auth", validate(googleAuthSchema), verifyGoogleIdToken);
module.exports = router;
