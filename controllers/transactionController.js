const db           = require('../config/database');
const Transaction  = require('../models/Transaction');
const Account      = require('../models/Account');
const TransactionLog = require('../models/TransactionLog');
const { appendHash }  = require('../services/hashChain');
const { runChecks }   = require('../services/fraudEngine');
const { ok, fail, getClientIp } = require('../utils/helpers');
const { buildDeviceFingerprint } = require('../utils/crypto');

// ---------- helper: run full post-commit pipeline ----------
async function postCommit(txn, primaryAccountId, req, txnType) {
  const ip          = getClientIp(req);
  const userAgent   = req.headers['user-agent'] || '';
  const fingerprint = buildDeviceFingerprint(ip, userAgent);
  const userId      = req.user.type === 'user' ? req.user.id : null;

  // Append to hash chain (may fail silently if DB trigger already created the hash)
  try {
    await appendHash(txn);
  } catch (err) {
    // Hash chain trigger in DB already handles this
    console.warn('Hash chain (app-level) skipped — likely handled by DB trigger:', err.message);
  }

  // Run fraud engine
  await runChecks({
    transaction:      txn,
    accountId:        primaryAccountId,
    userId,
    ip,
    deviceFingerprint: fingerprint,
    txnType,
  });
}

// POST /api/transactions/deposit
async function deposit(req, res) {
  const client = await db.connect();
  try {
    const { to_account_id, amount, description } = req.body;
    const userId   = req.user.type === 'user'  ? req.user.id : null;
    const staffId  = req.user.type === 'staff' ? req.user.id : null;
    const parsedAmount = parseFloat(amount);

    if (!to_account_id || isNaN(parsedAmount) || parsedAmount <= 0) {
      return fail(res, 'Invalid deposit parameters');
    }

    const account = await Account.findById(to_account_id);
    if (!account) return fail(res, 'Account not found', 404);
    if (account.status !== 'ACTIVE') return fail(res, 'Account is not active');

    // Customers can only deposit to their own accounts
    if (userId && account.user_id !== userId) return fail(res, 'Forbidden', 403);

    await client.query('BEGIN');

    const txn = await Transaction.create({
      to_account_id,
      amount: parsedAmount,
      transaction_type: 'DEPOSIT',
      status: 'SUCCESS',
      initiated_by_user:  userId,
      initiated_by_staff: staffId,
      description: description || 'Deposit',
    }, client);

    await Account.updateBalance(to_account_id, parseFloat(account.balance) + parsedAmount, client);

    await client.query('COMMIT');
    await postCommit(txn, to_account_id, req, 'DEPOSIT');

    return ok(res, txn, 201);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('deposit:', err);
    return fail(res, 'Deposit failed', 500);
  } finally {
    client.release();
  }
}

// POST /api/transactions/withdraw
async function withdraw(req, res) {
  const client = await db.connect();
  try {
    const { from_account_id, amount, description } = req.body;
    const userId   = req.user.type === 'user'  ? req.user.id : null;
    const staffId  = req.user.type === 'staff' ? req.user.id : null;
    const parsedAmount = parseFloat(amount);

    if (!from_account_id || isNaN(parsedAmount) || parsedAmount <= 0) {
      return fail(res, 'Invalid withdrawal parameters');
    }

    const account = await Account.findById(from_account_id);
    if (!account) return fail(res, 'Account not found', 404);
    if (account.status !== 'ACTIVE') return fail(res, 'Account is not active');
    if (userId && account.user_id !== userId) return fail(res, 'Forbidden', 403);
    if (parseFloat(account.balance) < parsedAmount) return fail(res, 'Insufficient funds');

    await client.query('BEGIN');

    const txn = await Transaction.create({
      from_account_id,
      amount: parsedAmount,
      transaction_type: 'WITHDRAWAL',
      status: 'SUCCESS',
      initiated_by_user:  userId,
      initiated_by_staff: staffId,
      description: description || 'Withdrawal',
    }, client);

    await Account.updateBalance(from_account_id, parseFloat(account.balance) - parsedAmount, client);

    await client.query('COMMIT');
    await postCommit(txn, from_account_id, req, 'WITHDRAWAL');

    return ok(res, txn, 201);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('withdraw:', err);
    return fail(res, 'Withdrawal failed', 500);
  } finally {
    client.release();
  }
}

// POST /api/transactions/transfer
async function transfer(req, res) {
  const client = await db.connect();
  try {
    const { from_account_id, to_account_id, amount, description } = req.body;
    const userId   = req.user.type === 'user'  ? req.user.id : null;
    const staffId  = req.user.type === 'staff' ? req.user.id : null;
    const parsedAmount = parseFloat(amount);

    if (!from_account_id || !to_account_id || isNaN(parsedAmount) || parsedAmount <= 0) {
      return fail(res, 'Invalid transfer parameters');
    }

    const fromAccount = await Account.findById(from_account_id);
    if (!fromAccount) return fail(res, 'Source account not found', 404);
    if (fromAccount.status !== 'ACTIVE') return fail(res, 'Source account is not active');
    if (userId && fromAccount.user_id !== userId) return fail(res, 'Forbidden', 403);
    if (parseFloat(fromAccount.balance) < parsedAmount) return fail(res, 'Insufficient funds');

    const toAccount = await Account.findById(to_account_id);
    if (!toAccount) return fail(res, 'No active account found for that account ID', 404);
    if (toAccount.status !== 'ACTIVE') return fail(res, 'Destination account is not active');
    if (toAccount.account_id === fromAccount.account_id) return fail(res, 'Cannot transfer to your own account');
    if (toAccount.user_id === fromAccount.user_id) return fail(res, 'Cannot transfer to your own account');

    await client.query('BEGIN');

    const txn = await Transaction.create({
      from_account_id,
      to_account_id: toAccount.account_id,
      amount: parsedAmount,
      transaction_type: 'TRANSFER',
      status: 'SUCCESS',
      initiated_by_user:  userId,
      initiated_by_staff: staffId,
      description: description || 'Transfer',
    }, client);

    await Account.updateBalance(from_account_id, parseFloat(fromAccount.balance) - parsedAmount, client);
    await Account.updateBalance(toAccount.account_id, parseFloat(toAccount.balance) + parsedAmount, client);

    await client.query('COMMIT');
    await postCommit(txn, from_account_id, req, 'TRANSFER');

    return ok(res, txn, 201);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('transfer:', err);
    return fail(res, 'Transfer failed', 500);
  } finally {
    client.release();
  }
}

// GET /api/transactions
async function listTransactions(req, res) {
  try {
    const { page, limit, status, type } = req.query;
    let txns;
    if (req.user.type === 'user') {
      txns = await Transaction.findByUserId(req.user.id, parseInt(limit || 50));
    } else {
      txns = await Transaction.findAll({ page, limit, status, type });
    }
    return ok(res, txns);
  } catch (err) {
    console.error('listTransactions:', err);
    return fail(res, 'Failed to list transactions', 500);
  }
}

// GET /api/transactions/:id
async function getTransaction(req, res) {
  try {
    const txn = await Transaction.findById(req.params.id);
    if (!txn) return fail(res, 'Transaction not found', 404);
    return ok(res, txn);
  } catch (err) {
    console.error('getTransaction:', err);
    return fail(res, 'Failed to get transaction', 500);
  }
}

module.exports = { deposit, withdraw, transfer, listTransactions, getTransaction };
