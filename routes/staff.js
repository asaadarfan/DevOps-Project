const router = require('express').Router();
const ctrl   = require('../controllers/staffController');
const { authenticate } = require('../middleware/auth');
const { isAdmin, isManager } = require('../middleware/roles');

router.use(authenticate);

router.get('/',      isManager, ctrl.listStaff);
router.get('/:id',   isManager, ctrl.getStaff);
router.post('/',     isAdmin,   ctrl.createStaff);
router.patch('/:id', isAdmin,   ctrl.updateStaff);
router.delete('/:id',isAdmin,   ctrl.deactivateStaff);

module.exports = router;
