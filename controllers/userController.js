const User           = require('../models/User');
const Account        = require('../models/Account');
const DeviceSession  = require('../models/DeviceSession');
const { ok, fail }   = require('../utils/helpers');

// GET /api/users  (staff only)
async function listUsers(req, res) {
  try {
    const { page, limit } = req.query;
    const users = await User.findAll({ page, limit });
    const total = await User.countAll();
    return ok(res, { users, total });
  } catch (err) {
    console.error('listUsers:', err);
    return fail(res, 'Failed to list users', 500);
  }
}

// GET /api/users/:id
async function getUser(req, res) {
  try {
    const id = req.user.type === 'user' ? req.user.id : req.params.id;
    const user = await User.findById(id);
    if (!user) return fail(res, 'User not found', 404);
    return ok(res, user);
  } catch (err) {
    console.error('getUser:', err);
    return fail(res, 'Failed to get user', 500);
  }
}

// PATCH /api/users/:id
async function updateUser(req, res) {
  try {
    const id = req.user.type === 'user' ? req.user.id : req.params.id;
    const allowed = ['first_name','last_name','phone','address'];
    const fields  = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) fields[key] = req.body[key];
    }
    if (Object.keys(fields).length === 0) return fail(res, 'No valid fields to update');
    const updated = await User.update(id, fields);
    return ok(res, updated);
  } catch (err) {
    console.error('updateUser:', err);
    return fail(res, 'Failed to update user', 500);
  }
}

// DELETE /api/users/:id  (admin only — soft deactivate)
async function deactivateUser(req, res) {
  try {
    await User.deactivate(req.params.id);
    return ok(res, { message: 'User deactivated' });
  } catch (err) {
    console.error('deactivateUser:', err);
    return fail(res, 'Failed to deactivate user', 500);
  }
}

// GET /api/users/sessions  — customer's own sessions
async function getMySessions(req, res) {
  try {
    const sessions = await DeviceSession.findByUserId(req.user.id);
    return ok(res, sessions);
  } catch (err) {
    console.error('getMySessions:', err);
    return fail(res, 'Failed to get sessions', 500);
  }
}

// PATCH /api/users/sessions/:id/trust
async function trustSession(req, res) {
  try {
    await DeviceSession.trust(req.params.id);
    return ok(res, { message: 'Session trusted' });
  } catch (err) {
    console.error('trustSession:', err);
    return fail(res, 'Failed to trust session', 500);
  }
}

module.exports = { listUsers, getUser, updateUser, deactivateUser, getMySessions, trustSession };
