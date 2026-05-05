const router  = require('express').Router();
const { body } = require('express-validator');
const ctrl    = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const { handleValidationErrors } = require('../middleware/validate');

const emailRule    = body('email').isEmail().normalizeEmail().withMessage('Valid email required');
const passwordRule = body('password').isLength({ min: 6 }).withMessage('Password min 6 characters');

router.post('/register',
  [
    body('first_name').notEmpty().withMessage('First name required'),
    body('last_name').notEmpty().withMessage('Last name required'),
    emailRule,
    passwordRule,
  ],
  handleValidationErrors,
  ctrl.registerUser
);

router.post('/login',      [emailRule, passwordRule], handleValidationErrors, ctrl.loginUser);
router.post('/staff/login',[emailRule, passwordRule], handleValidationErrors, ctrl.loginStaff);
router.get('/me', authenticate, ctrl.getMe);

module.exports = router;
