const router = require('express').Router();
const ctrl   = require('../controllers/fraudController');
const { authenticate } = require('../middleware/auth');
const { isFraudAnalyst } = require('../middleware/roles');

router.use(authenticate);

router.get('/stats', isFraudAnalyst, ctrl.fraudStats);
router.get('/',      ctrl.listAlerts);
router.get('/:id',   ctrl.getAlert);
router.patch('/:id/resolve', isFraudAnalyst, ctrl.resolveAlert);
router.patch('/:id/assign',  isFraudAnalyst, ctrl.assignAlert);

module.exports = router;
