const router = require('express').Router();
const ctrl   = require('../controllers/reportController');
const { authenticate } = require('../middleware/auth');
const { isManager, isAnyStaff } = require('../middleware/roles');

router.use(authenticate);

router.get('/dashboard',      isAnyStaff, ctrl.dashboard);
router.get('/summary',        isAnyStaff, ctrl.summary);
router.get('/top-accounts',   isManager,  ctrl.topAccounts);
router.get('/fraud-by-branch',isManager,  ctrl.fraudBranchReport);

module.exports = router;
