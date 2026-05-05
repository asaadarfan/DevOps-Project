const FraudAlert = require('../models/FraudAlert');
const { ok, fail } = require('../utils/helpers');

// GET /api/fraud
async function listAlerts(req, res) {
  try {
    const { status, risk_level, page, limit } = req.query;
    // Customers see only their own alerts
    if (req.user.type === 'user') {
      const alerts = await FraudAlert.findByAccountUser(req.user.id);
      return ok(res, alerts);
    }
    const alerts = await FraudAlert.findAll({ status, risk_level, page, limit });
    return ok(res, alerts);
  } catch (err) {
    console.error('listAlerts:', err);
    return fail(res, 'Failed to list alerts', 500);
  }
}

// GET /api/fraud/:id
async function getAlert(req, res) {
  try {
    const alert = await FraudAlert.findById(req.params.id);
    if (!alert) return fail(res, 'Alert not found', 404);
    return ok(res, alert);
  } catch (err) {
    console.error('getAlert:', err);
    return fail(res, 'Failed to get alert', 500);
  }
}

// PATCH /api/fraud/:id/resolve
async function resolveAlert(req, res) {
  try {
    const { status } = req.body; // 'resolved' or 'rejected'
    if (!['resolved', 'rejected'].includes(status)) return fail(res, 'Status must be resolved or rejected');

    const alert = await FraudAlert.resolve(req.params.id, status);
    if (!alert) return fail(res, 'Alert not found', 404);
    return ok(res, alert);
  } catch (err) {
    console.error('resolveAlert:', err);
    return fail(res, 'Failed to resolve alert', 500);
  }
}

// PATCH /api/fraud/:id/assign
async function assignAlert(req, res) {
  try {
    const { analyst_id } = req.body;
    if (!analyst_id) return fail(res, 'analyst_id required');

    const alert = await FraudAlert.assign(req.params.id, analyst_id);
    if (!alert) return fail(res, 'Alert not found', 404);
    return ok(res, alert);
  } catch (err) {
    console.error('assignAlert:', err);
    return fail(res, 'Failed to assign alert', 500);
  }
}

// GET /api/fraud/stats
async function fraudStats(req, res) {
  try {
    const stats = await FraudAlert.countByStatus();
    return ok(res, stats);
  } catch (err) {
    console.error('fraudStats:', err);
    return fail(res, 'Failed to get stats', 500);
  }
}

module.exports = { listAlerts, getAlert, resolveAlert, assignAlert, fraudStats };
