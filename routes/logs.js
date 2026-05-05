const router = require('express').Router();
const ctrl   = require('../controllers/logController');
const { authenticate } = require('../middleware/auth');
const { isAnyStaff } = require('../middleware/roles');

router.use(authenticate, isAnyStaff);

router.get('/',                    ctrl.listLogs);
router.get('/transaction/:txnId',  ctrl.getLogsForTransaction);

module.exports = router;
