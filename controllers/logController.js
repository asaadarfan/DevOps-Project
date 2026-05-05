const TransactionLog = require('../models/TransactionLog');
const { ok, fail }   = require('../utils/helpers');

async function listLogs(req, res) {
  try {
    const { page, limit, action } = req.query;
    const logs = await TransactionLog.findAll({ page, limit, action });
    return ok(res, logs);
  } catch (err) {
    console.error('listLogs:', err);
    return fail(res, 'Failed to list logs', 500);
  }
}

async function getLogsForTransaction(req, res) {
  try {
    const logs = await TransactionLog.findByTransactionId(req.params.txnId);
    return ok(res, logs);
  } catch (err) {
    console.error('getLogsForTransaction:', err);
    return fail(res, 'Failed to get logs', 500);
  }
}

module.exports = { listLogs, getLogsForTransaction };
