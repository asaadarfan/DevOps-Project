const router = require('express').Router();
const ctrl   = require('../controllers/branchController');
const { authenticate } = require('../middleware/auth');
const { isAdmin, isManager } = require('../middleware/roles');

router.get('/',       ctrl.listBranches);
router.get('/:id',    ctrl.getBranch);
router.post('/',      authenticate, isAdmin,   ctrl.createBranch);
router.patch('/:id',  authenticate, isManager, ctrl.updateBranch);

module.exports = router;
