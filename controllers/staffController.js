const bcrypt     = require('bcryptjs');
const Staff      = require('../models/Staff');
const { ok, fail } = require('../utils/helpers');

// GET /api/staff
async function listStaff(req, res) {
  try {
    const staff = await Staff.findAll();
    return ok(res, staff);
  } catch (err) {
    console.error('listStaff:', err);
    return fail(res, 'Failed to list staff', 500);
  }
}

// GET /api/staff/:id
async function getStaff(req, res) {
  try {
    const member = await Staff.findById(req.params.id);
    if (!member) return fail(res, 'Staff not found', 404);
    return ok(res, member);
  } catch (err) {
    console.error('getStaff:', err);
    return fail(res, 'Failed to get staff', 500);
  }
}

// POST /api/staff  (admin only)
async function createStaff(req, res) {
  try {
    const { first_name, last_name, email, password, phone, role, branch_id } = req.body;
    const exists = await Staff.findByEmail(email);
    if (exists) return fail(res, 'Email already registered');

    const password_hash = await bcrypt.hash(password, 12);
    const member = await Staff.create({ first_name, last_name, email, password_hash, phone, role, branch_id });
    return ok(res, member, 201);
  } catch (err) {
    console.error('createStaff:', err);
    return fail(res, 'Failed to create staff', 500);
  }
}

// PATCH /api/staff/:id
async function updateStaff(req, res) {
  try {
    const allowed = ['first_name','last_name','phone','role','branch_id','is_active'];
    const fields  = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) fields[key] = req.body[key];
    }
    if (Object.keys(fields).length === 0) return fail(res, 'No valid fields to update');
    const updated = await Staff.update(req.params.id, fields);
    if (!updated) return fail(res, 'Staff not found', 404);
    return ok(res, updated);
  } catch (err) {
    console.error('updateStaff:', err);
    return fail(res, 'Failed to update staff', 500);
  }
}

// DELETE /api/staff/:id  (admin only)
async function deactivateStaff(req, res) {
  try {
    await Staff.deactivate(req.params.id);
    return ok(res, { message: 'Staff deactivated' });
  } catch (err) {
    console.error('deactivateStaff:', err);
    return fail(res, 'Failed to deactivate staff', 500);
  }
}

module.exports = { listStaff, getStaff, createStaff, updateStaff, deactivateStaff };
