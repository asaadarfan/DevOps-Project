const Branch     = require('../models/Branch');
const { ok, fail } = require('../utils/helpers');

async function listBranches(req, res) {
  try {
    const branches = await Branch.findAll();
    return ok(res, branches);
  } catch (err) {
    return fail(res, 'Failed to list branches', 500);
  }
}

async function getBranch(req, res) {
  try {
    const branch = await Branch.findById(req.params.id);
    if (!branch) return fail(res, 'Branch not found', 404);
    const staffCount   = await Branch.countStaff(branch.branch_id);
    const accountCount = await Branch.countAccounts(branch.branch_id);
    return ok(res, { ...branch, staffCount, accountCount });
  } catch (err) {
    return fail(res, 'Failed to get branch', 500);
  }
}

async function createBranch(req, res) {
  try {
    const { name, address, city, phone } = req.body;
    if (!name || !address || !city) return fail(res, 'name, address, city are required');
    const branch = await Branch.create({ name, address, city, phone });
    return ok(res, branch, 201);
  } catch (err) {
    if (err.constraint === 'branch_name_key') return fail(res, 'Branch name already exists');
    return fail(res, 'Failed to create branch', 500);
  }
}

async function updateBranch(req, res) {
  try {
    const allowed = ['name','address','city','phone','manager_id'];
    const fields  = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) fields[key] = req.body[key];
    }
    const branch = await Branch.update(req.params.id, fields);
    if (!branch) return fail(res, 'Branch not found', 404);
    return ok(res, branch);
  } catch (err) {
    return fail(res, 'Failed to update branch', 500);
  }
}

module.exports = { listBranches, getBranch, createBranch, updateBranch };
