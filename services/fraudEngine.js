const Transaction  = require('../models/Transaction');
const FraudAlert   = require('../models/FraudAlert');
const DeviceSession = require('../models/DeviceSession');
const TransactionLog = require('../models/TransactionLog');
const Staff        = require('../models/Staff');

const HIGH_AMOUNT         = parseFloat(process.env.FRAUD_HIGH_AMOUNT                   || '10000');
const VELOCITY_COUNT      = parseInt(process.env.FRAUD_VELOCITY_COUNT                  || '5');
const VELOCITY_WINDOW     = parseInt(process.env.FRAUD_VELOCITY_WINDOW_MINUTES         || '60');
const RAPID_TRANSFER_COUNT  = parseInt(process.env.FRAUD_RAPID_TRANSFER_COUNT          || '3');
const RAPID_TRANSFER_WINDOW = parseInt(process.env.FRAUD_RAPID_TRANSFER_WINDOW_MINUTES || '10');

/**
 * Run all fraud rules against a transaction.
 * Called after a successful commit.
 * Returns array of created FraudAlert rows.
 *
 * Note: transaction_type is resolved by the caller or can be passed as txnType.
 */
async function runChecks({ transaction, accountId, userId, ip, deviceFingerprint, txnType }) {
  const alerts = [];

  // Pick any available fraud analyst to auto-assign
  // Schema role_code is 'ANALYST'
  const analysts = await Staff.findByRole('ANALYST');
  const analyst  = analysts.length > 0 ? analysts[0].staff_id : null;

  // --- Rule 1: High Amount -----------------------------------------------
  if (parseFloat(transaction.amount) > HIGH_AMOUNT) {
    try {
      const alert = await FraudAlert.create({
        transaction_id:    transaction.transaction_id,
        account_id:        accountId,
        alert_type:        'HIGH_AMOUNT',
        risk_level:        'HIGH',
        description:       `Transaction amount ${transaction.amount} exceeds high-risk threshold of ${HIGH_AMOUNT}.`,
        assigned_analyst:  analyst,
      });
      alerts.push(alert);
    } catch (err) {
      console.error('Fraud check (high_amount):', err.message);
    }

    await TransactionLog.create({
      transaction_id:    transaction.transaction_id,
      action:            'flagged',
      performed_by_user: userId || null,
      performed_by_staff: null,
      notes:             'Auto-flagged: high amount',
    });
  }

  // --- Rule 2: Velocity (too many transactions in window) ----------------
  if (accountId) {
    const count = await Transaction.recentByAccount(accountId, VELOCITY_WINDOW);
    if (count >= VELOCITY_COUNT) {
      try {
        const alert = await FraudAlert.create({
          transaction_id:   transaction.transaction_id,
          account_id:       accountId,
          alert_type:       'VELOCITY',
          risk_level:       'MEDIUM',
          description:      `${count} transactions detected within the last ${VELOCITY_WINDOW} minutes (limit: ${VELOCITY_COUNT}).`,
          assigned_analyst: analyst,
        });
        alerts.push(alert);
      } catch (err) {
        console.error('Fraud check (velocity):', err.message);
      }

      await TransactionLog.create({
        transaction_id:    transaction.transaction_id,
        action:            'flagged',
        performed_by_user: userId || null,
        performed_by_staff: null,
        notes:             'Auto-flagged: velocity',
      });
    }
  }

  // --- Rule 3: New Device / IP ------------------------------------------
  if (userId && ip && deviceFingerprint) {
    const isKnown = await DeviceSession.isKnownDevice(userId, ip, deviceFingerprint);
    if (!isKnown) {
      try {
        const alert = await FraudAlert.create({
          transaction_id:   transaction.transaction_id,
          account_id:       accountId,
          alert_type:       'NEW_DEVICE',
          risk_level:       'LOW',
          description:      `Transaction initiated from an unrecognized device or IP address (${ip}).`,
          assigned_analyst: analyst,
        });
        alerts.push(alert);
      } catch (err) {
        console.error('Fraud check (new_device):', err.message);
      }
    }
  }

  // --- Rule 4: Rapid Transfers ------------------------------------------
  // txnType can be passed by the caller to avoid relying on a non-existent column
  const effectiveType = (txnType || '').toUpperCase();
  if (accountId && effectiveType === 'TRANSFER') {
    const count = await Transaction.recentTransfersByAccount(accountId, RAPID_TRANSFER_WINDOW);
    if (count >= RAPID_TRANSFER_COUNT) {
      try {
        const alert = await FraudAlert.create({
          transaction_id:   transaction.transaction_id,
          account_id:       accountId,
          alert_type:       'RAPID_TRANSFER',
          risk_level:       'HIGH',
          description:      `${count} transfers from this account in the last ${RAPID_TRANSFER_WINDOW} minutes (limit: ${RAPID_TRANSFER_COUNT}).`,
          assigned_analyst: analyst,
        });
        alerts.push(alert);
      } catch (err) {
        console.error('Fraud check (rapid_transfer):', err.message);
      }

      await TransactionLog.create({
        transaction_id:    transaction.transaction_id,
        action:            'flagged',
        performed_by_user: userId || null,
        performed_by_staff: null,
        notes:             'Auto-flagged: rapid transfer',
      });
    }
  }

  return alerts;
}

module.exports = { runChecks };
