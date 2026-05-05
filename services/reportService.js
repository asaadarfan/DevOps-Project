const db = require('../config/database');

/**
 * Generate a daily or weekly summary report.
 * period: 'daily' | 'weekly'
 */
async function generateTransactionReport(period = 'daily') {
  const interval = period === 'weekly' ? '7 days' : '1 day';

  const { rows: txnStats } = await db.query(
    `SELECT transaction_type, status, COUNT(*) AS count, COALESCE(SUM(amount),0) AS total_amount
     FROM transaction
     WHERE created_at >= NOW() - $1::INTERVAL
     GROUP BY transaction_type, status
     ORDER BY transaction_type, status`,
    [interval]
  );

  const { rows: fraudStats } = await db.query(
    `SELECT risk_level, status, COUNT(*) AS count
     FROM fraud_alert
     WHERE created_at >= NOW() - $1::INTERVAL
     GROUP BY risk_level, status`,
    [interval]
  );

  const { rows: balanceStats } = await db.query(
    `SELECT SUM(balance) AS total_balance, COUNT(*) AS account_count
     FROM account WHERE status = 'active'`
  );

  const { rows: newUsers } = await db.query(
    `SELECT COUNT(*) AS count FROM users WHERE created_at >= NOW() - $1::INTERVAL`,
    [interval]
  );

  return {
    period,
    generatedAt:    new Date().toISOString(),
    transactions:   txnStats,
    fraudAlerts:    fraudStats,
    totalBalance:   parseFloat(balanceStats[0]?.total_balance || 0),
    activeAccounts: parseInt(balanceStats[0]?.account_count  || 0),
    newCustomers:   parseInt(newUsers[0]?.count || 0),
  };
}

/** Top 10 accounts by transaction volume in the last 30 days */
async function topAccountsByVolume() {
  const { rows } = await db.query(
    `SELECT a.account_number, u.first_name || ' ' || u.last_name AS owner,
            COUNT(t.transaction_id) AS txn_count, SUM(t.amount) AS total_volume
     FROM transaction t
     JOIN account a ON a.account_id IN (t.from_account_id, t.to_account_id)
     JOIN users   u ON a.user_id = u.user_id
     WHERE t.created_at >= NOW() - '30 days'::INTERVAL
       AND t.status = 'success'
     GROUP BY a.account_number, u.first_name, u.last_name
     ORDER BY total_volume DESC
     LIMIT 10`
  );
  return rows;
}

/** Fraud summary per branch */
async function fraudByBranch() {
  const { rows } = await db.query(
    `SELECT b.name AS branch_name, fa.risk_level, COUNT(*) AS alert_count
     FROM fraud_alert fa
     JOIN account a ON fa.account_id = a.account_id
     JOIN branch  b ON a.branch_id   = b.branch_id
     GROUP BY b.name, fa.risk_level
     ORDER BY b.name, fa.risk_level`
  );
  return rows;
}

module.exports = { generateTransactionReport, topAccountsByVolume, fraudByBranch };
