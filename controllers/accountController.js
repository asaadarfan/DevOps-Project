const Account = require('../models/Account');
const { ok, fail } = require('../utils/helpers');

// POST /api/accounts
async function createAccount(req, res) {
  try {
    const { user_id, branch_id, account_type, initial_deposit = 0 } = req.body;
    const staffId = req.user.type === 'staff' ? req.user.id : null;

    // Customers can create their own accounts; staff can create for any user
    const targetUserId = req.user.type === 'user' ? req.user.id : user_id;
    if (!targetUserId) return fail(res, 'user_id is required');

    const account = await Account.create({
      user_id: targetUserId,
      branch_id: branch_id || 1,
      account_type,
      balance: parseFloat(initial_deposit),
      created_by_staff: staffId,
    });
    return ok(res, account, 201);
  } catch (err) {
    console.error('createAccount:', err);
    return fail(res, 'Failed to create account', 500);
  }
}

// GET /api/accounts  (staff sees all; customer sees own)
async function listAccounts(req, res) {
  try {
    let accounts;
    if (req.user.type === 'user') {
      accounts = await Account.findByUserId(req.user.id);
    } else {
      accounts = await Account.findAll({ page: req.query.page, limit: req.query.limit });
    }
    return ok(res, accounts);
  } catch (err) {
    console.error('listAccounts:', err);
    return fail(res, 'Failed to list accounts', 500);
  }
}

// GET /api/accounts/:id
async function getAccount(req, res) {
  try {
    const account = await Account.findById(req.params.id);
    if (!account) return fail(res, 'Account not found', 404);

    // Customers can only see their own accounts
    if (req.user.type === 'user' && account.user_id !== req.user.id) {
      return fail(res, 'Forbidden', 403);
    }
    return ok(res, account);
  } catch (err) {
    console.error('getAccount:', err);
    return fail(res, 'Failed to get account', 500);
  }
}

// PATCH /api/accounts/:id/status  (staff only)
async function updateAccountStatus(req, res) {
  try {
    const { status } = req.body;
    const validStatuses = ['ACTIVE', 'FROZEN', 'CLOSED'];
    if (!validStatuses.includes(status)) return fail(res, 'Invalid status');

    const account = await Account.updateStatus(req.params.id, status);
    if (!account) return fail(res, 'Account not found', 404);
    return ok(res, account);
  } catch (err) {
    console.error('updateAccountStatus:', err);
    return fail(res, 'Failed to update account', 500);
  }
}

module.exports = { createAccount, listAccounts, getAccount, updateAccountStatus };
