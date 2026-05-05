const { generateTransactionReport, topAccountsByVolume, fraudByBranch } = require('../services/reportService');
const Account     = require('../models/Account');
const User        = require('../models/User');
const Transaction = require('../models/Transaction');
const FraudAlert  = require('../models/FraudAlert');
const { ok, fail } = require('../utils/helpers');

// GET /api/reports/summary?period=daily|weekly
async function summary(req, res) {
  try {
    const { period } = req.query;
    const report = await generateTransactionReport(period || 'daily');
    return ok(res, report);
  } catch (err) {
    console.error('summary:', err);
    return fail(res, 'Report generation failed', 500);
  }
}

// GET /api/reports/dashboard  — admin overview numbers
async function dashboard(req, res) {
  try {
    const [totalAccounts, totalBalance, totalTxns, fraudStats] = await Promise.all([
      Account.countAll(),
      Account.totalBalance(),
      Transaction.countAll(),
      FraudAlert.countByStatus(),
    ]);

    const pendingAlerts = fraudStats.find(s => s.status === 'pending')?.count || 0;
    const [totalUsers] = await Promise.all([User.countAll()]);

    return ok(res, {
      totalUsers,
      totalAccounts,
      totalBalance,
      totalTransactions: totalTxns,
      pendingFraudAlerts: parseInt(pendingAlerts),
      fraudByStatus: fraudStats,
    });
  } catch (err) {
    console.error('dashboard:', err);
    return fail(res, 'Dashboard fetch failed', 500);
  }
}

// GET /api/reports/top-accounts
async function topAccounts(req, res) {
  try {
    const rows = await topAccountsByVolume();
    return ok(res, rows);
  } catch (err) {
    console.error('topAccounts:', err);
    return fail(res, 'Failed to get top accounts', 500);
  }
}

// GET /api/reports/fraud-by-branch
async function fraudBranchReport(req, res) {
  try {
    const rows = await fraudByBranch();
    return ok(res, rows);
  } catch (err) {
    console.error('fraudBranchReport:', err);
    return fail(res, 'Failed to get fraud by branch', 500);
  }
}

module.exports = { summary, dashboard, topAccounts, fraudBranchReport };
