const router = require('express').Router();
const ctrl   = require('../controllers/hashController');
const { authenticate } = require('../middleware/auth');
const { isAdmin, isAnyStaff } = require('../middleware/roles');

router.use(authenticate);

router.get('/verify',   isAnyStaff, ctrl.verifyIntegrity);
router.get('/chain',    isAnyStaff, ctrl.getChain);
router.get('/:txnId',  isAnyStaff, ctrl.getHashForTransaction);

module.exports = router;
