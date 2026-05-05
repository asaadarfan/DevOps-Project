const router = require('express').Router();
const ctrl   = require('../controllers/accountController');
const { authenticate } = require('../middleware/auth');
const { isTeller, isManager, isAnyStaff } = require('../middleware/roles');

router.use(authenticate);

router.get('/',    ctrl.listAccounts);
router.get('/:id', ctrl.getAccount);
router.post('/',   isAnyStaff, ctrl.createAccount);

// Staff-only: freeze/close/activate accounts
router.patch('/:id/status', isAnyStaff, ctrl.updateAccountStatus);

module.exports = router;
