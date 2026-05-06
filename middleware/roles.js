const { fail } = require('../utils/helpers');

/**
 * Allow only staff with specific roles.
 * Role codes from lkp_staff_role: TELLER, ANALYST, SUPERVISOR, MANAGER, ADMIN
 * Comparison is case-insensitive so both 'admin' and 'ADMIN' work.
 * Usage: requireRole('ADMIN') or requireRole('MANAGER', 'ADMIN')
 */
function requireRole(...roles) {
  const upperRoles = roles.map(r => r.toUpperCase());
  return (req, res, next) => {
    if (!req.user) return fail(res, 'Unauthorized', 401);
    if (req.user.type !== 'staff') return fail(res, 'Staff only', 403);
    const userRole = (req.user.role || '').toUpperCase();
    if (!upperRoles.includes(userRole)) {
      return fail(res, `Required role: ${roles.join(' or ')}`, 403);
    }
    next();
  };
}

// Named convenience exports — using schema role_codes
const isAdmin         = requireRole('ADMIN');
const isManager       = requireRole('MANAGER', 'ADMIN');
const isFraudAnalyst  = requireRole('ANALYST', 'MANAGER', 'ADMIN');
const isTeller        = requireRole('TELLER', 'MANAGER', 'ADMIN');
const isAnyStaff      = requireRole('TELLER', 'ANALYST', 'SUPERVISOR', 'MANAGER', 'ADMIN');

module.exports = { requireRole, isAdmin, isManager, isFraudAnalyst, isTeller, isAnyStaff };
