const express = require('express');
const { createTrain, createRoute, getAllTrains, getTrainById } = require('../controllers/train.controller');
const { getUserContext } = require('../middlewares/getUserContext.middleware');
const { validate } = require('../middlewares/validate.middleware');
const { createTrainSchema, createRouteSchema } = require('../validators/admin.schema');

const router = express.Router();

router.post("/train", getUserContext, validate(createTrainSchema), createTrain);
router.get("/train", getUserContext, getAllTrains);
router.get("/train/:trainId", getUserContext, getTrainById);
router.post("/route", getUserContext, validate(createRouteSchema), createRoute);

module.exports = router;
