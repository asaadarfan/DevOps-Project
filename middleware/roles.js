const { fail } = require('../utils/helpers');

/**
 * Allow only staff with specific roles.
 * Usage: requireRole('admin') or requireRole('admin', 'manager')
 */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return fail(res, 'Unauthorized', 401);
    if (req.user.type !== 'staff') return fail(res, 'Staff only', 403);
    if (!roles.includes(req.user.role)) {
      return fail(res, `Required role: ${roles.join(' or ')}`, 403);
    }
    next();
  };
}

// Named convenience exports
const isAdmin         = requireRole('admin');
const isManager       = requireRole('manager', 'admin');
const isFraudAnalyst  = requireRole('fraud_analyst', 'manager', 'admin');
const isTeller        = requireRole('teller', 'manager', 'admin');
const isAnyStaff      = requireRole('teller', 'fraud_analyst', 'manager', 'admin');

module.exports = { requireRole, isAdmin, isManager, isFraudAnalyst, isTeller, isAnyStaff };
