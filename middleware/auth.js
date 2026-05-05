const jwt = require('jsonwebtoken');
const jwtConfig = require('../config/jwt');
const { fail } = require('../utils/helpers');

/**
 * Verify JWT and attach decoded payload to req.user.
 * Payload shape: { id, email, role, type: 'user' | 'staff' }
 */
function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return fail(res, 'Authentication token required', 401);
  }

  const token = authHeader.split(' ')[1];
  try {
    req.user = jwt.verify(token, jwtConfig.secret);
    next();
  } catch (err) {
    const msg = err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token';
    return fail(res, msg, 401);
  }
}

/** Require the JWT belongs to a customer (not staff) */
function requireCustomer(req, res, next) {
  if (!req.user || req.user.type !== 'user') {
    return fail(res, 'Customer access only', 403);
  }
  next();
}

/** Require the JWT belongs to any staff member */
function requireStaff(req, res, next) {
  if (!req.user || req.user.type !== 'staff') {
    return fail(res, 'Staff access only', 403);
  }
  next();
}

module.exports = { authenticate, requireCustomer, requireStaff };
