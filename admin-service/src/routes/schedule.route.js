const express = require('express');
const { createSchedule, cancelSchedule, getAllSchedules } = require('../controllers/schedule.controller');
const { getUserContext } = require('../middlewares/getUserContext.middleware');
const { validate } = require('../middlewares/validate.middleware');
const { createScheduleSchema, listSchedulesQuerySchema } = require('../validators/admin.schema');

const router = express.Router();

router.post("/schedule", getUserContext, validate(createScheduleSchema), createSchedule);
router.put('/schedule/:scheduleId', getUserContext, cancelSchedule);
router.get('/schedule', getUserContext, validate(listSchedulesQuerySchema, 'query'), getAllSchedules);
module.exports = router;
