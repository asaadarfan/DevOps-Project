const bcrypt      = require('bcryptjs');
const jwt         = require('jsonwebtoken');
const jwtConfig   = require('../config/jwt');
const User        = require('../models/User');
const Account     = require('../models/Account');
const Staff       = require('../models/Staff');
const DeviceSession = require('../models/DeviceSession');
const { ok, fail, getClientIp } = require('../utils/helpers');
const { buildDeviceFingerprint } = require('../utils/crypto');

// POST /api/auth/register
async function registerUser(req, res) {
  try {
    const { first_name, last_name, email, password, phone, address, national_id, date_of_birth, branch_id } = req.body;

    const exists = await User.findByEmail(email);
    if (exists) return fail(res, 'Email already registered');

    const password_hash = await bcrypt.hash(password, 12);
    const user = await User.create({ first_name, last_name, email, password_hash, phone, address, national_id, date_of_birth, branch_id });

    // Auto-create a Current Account for every new user
    await Account.create({
      user_id: user.user_id,
      branch_id: branch_id || 1,
      account_type: 'current',
      balance: 0,
      created_by_staff: null,
    });

    const token = jwt.sign(
      { id: user.user_id, email: user.email, role: 'customer', type: 'user' },
      jwtConfig.secret,
      { expiresIn: jwtConfig.expiresIn }
    );

    return ok(res, { token, user }, 201);
  } catch (err) {
    console.error('registerUser:', err);
    if (err.constraint === 'users_national_id_key') return fail(res, 'National ID already registered');
    return fail(res, 'Registration failed', 500);
  }
}

// POST /api/auth/login
async function loginUser(req, res) {
  try {
    const { email, password } = req.body;
    const ip          = getClientIp(req);
    const userAgent   = req.headers['user-agent'] || '';
    const fingerprint = buildDeviceFingerprint(ip, userAgent);

    const user = await User.findByEmail(email);
    if (!user || !user.is_active) return fail(res, 'Invalid credentials', 401);

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return fail(res, 'Invalid credentials', 401);

    // Track device session
    const knownSession = await DeviceSession.findActive(user.user_id, fingerprint);
    if (!knownSession) {
      await DeviceSession.create({ user_id: user.user_id, device_fingerprint: fingerprint, ip_address: ip, user_agent: userAgent });
    } else {
      await DeviceSession.touch(user.user_id, fingerprint);
    }

    const token = jwt.sign(
      { id: user.user_id, email: user.email, role: 'customer', type: 'user' },
      jwtConfig.secret,
      { expiresIn: jwtConfig.expiresIn }
    );

    const { password_hash, ...safeUser } = user;
    return ok(res, { token, user: safeUser });
  } catch (err) {
    console.error('loginUser:', err);
    return fail(res, 'Login failed', 500);
  }
}

// POST /api/auth/staff/login
async function loginStaff(req, res) {
  try {
    const { email, password } = req.body;

    const staff = await Staff.findByEmail(email);
    if (!staff || !staff.is_active) return fail(res, 'Invalid credentials', 401);

    const match = await bcrypt.compare(password, staff.password_hash);
    if (!match) return fail(res, 'Invalid credentials', 401);

    const token = jwt.sign(
      { id: staff.staff_id, email: staff.email, role: staff.role, type: 'staff' },
      jwtConfig.secret,
      { expiresIn: jwtConfig.expiresIn }
    );

    const { password_hash, ...safeStaff } = staff;
    return ok(res, { token, staff: safeStaff });
  } catch (err) {
    console.error('loginStaff:', err);
    return fail(res, 'Login failed', 500);
  }
}

// GET /api/auth/me
async function getMe(req, res) {
  try {
    if (req.user.type === 'staff') {
      const staff = await Staff.findById(req.user.id);
      if (!staff) return fail(res, 'Not found', 404);
      return ok(res, staff);
    } else {
      const user = await User.findById(req.user.id);
      if (!user) return fail(res, 'Not found', 404);
      return ok(res, user);
    }
  } catch (err) {
    console.error('getMe:', err);
    return fail(res, 'Failed to fetch profile', 500);
  }
}

module.exports = { registerUser, loginUser, loginStaff, getMe };
