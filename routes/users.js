const router = require('express').Router();
const ctrl   = require('../controllers/userController');
const { authenticate } = require('../middleware/auth');
const { isAdmin, isAnyStaff } = require('../middleware/roles');

router.use(authenticate);

router.get('/sessions',          ctrl.getMySessions);
router.patch('/sessions/:id/trust', ctrl.trustSession);
router.get('/',     isAnyStaff,  ctrl.listUsers);
router.get('/:id',               ctrl.getUser);
router.patch('/:id',             ctrl.updateUser);
router.delete('/:id', isAdmin,   ctrl.deactivateUser);

module.exports = router;
