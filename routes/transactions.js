const router = require('express').Router();
const ctrl   = require('../controllers/transactionController');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);

router.post('/deposit',    ctrl.deposit);
router.post('/withdraw',   ctrl.withdraw);
router.post('/transfer',   ctrl.transfer);
router.get('/',            ctrl.listTransactions);
router.get('/:id',         ctrl.getTransaction);

module.exports = router;
