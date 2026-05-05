const db = require('../config/database');

const FraudAlert = {
  async create({ transaction_id, account_id, alert_type, risk_level, description, assigned_analyst }) {
    const { rows } = await db.query(
      `INSERT INTO fraud_alert (transaction_id, account_id, alert_type, risk_level, description, assigned_analyst)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [transaction_id, account_id, alert_type, risk_level, description, assigned_analyst]
    );
    return rows[0];
  },

  async findById(id) {
    const { rows } = await db.query(
      `SELECT fa.*, t.amount, t.transaction_type, t.created_at AS txn_date,
              s.first_name || ' ' || s.last_name AS analyst_name,
              a.account_number
       FROM fraud_alert fa
       JOIN transaction t  ON fa.transaction_id   = t.transaction_id
       JOIN account     a  ON fa.account_id        = a.account_id
       LEFT JOIN bank_staff s ON fa.assigned_analyst = s.staff_id
       WHERE fa.alert_id = $1`,
      [id]
    );
    return rows[0] || null;
  },

  async findAll({ status, risk_level, page = 1, limit = 20 } = {}) {
    const offset = (page - 1) * limit;
    let q = `
      SELECT fa.*, t.amount, t.transaction_type, t.created_at AS txn_date,
             s.first_name || ' ' || s.last_name AS analyst_name,
             a.account_number
      FROM fraud_alert fa
      JOIN transaction t  ON fa.transaction_id   = t.transaction_id
      JOIN account     a  ON fa.account_id        = a.account_id
      LEFT JOIN bank_staff s ON fa.assigned_analyst = s.staff_id
      WHERE 1=1`;
    const params = [];
    if (status)     { params.push(status);     q += ` AND fa.status = $${params.length}`; }
    if (risk_level) { params.push(risk_level); q += ` AND fa.risk_level = $${params.length}`; }
    params.push(limit, offset);
    q += ` ORDER BY fa.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`;
    const { rows } = await db.query(q, params);
    return rows;
  },

  async findByAccountUser(userId) {
    const { rows } = await db.query(
      `SELECT fa.*, t.amount, t.transaction_type
       FROM fraud_alert fa
       JOIN transaction t ON fa.transaction_id = t.transaction_id
       JOIN account     a ON fa.account_id     = a.account_id
       WHERE a.user_id = $1
       ORDER BY fa.created_at DESC`,
      [userId]
    );
    return rows;
  },

  async resolve(alertId, status) {
    const { rows } = await db.query(
      `UPDATE fraud_alert
       SET status = $1, resolved_at = CURRENT_TIMESTAMP
       WHERE alert_id = $2
       RETURNING *`,
      [status, alertId]
    );
    return rows[0] || null;
  },

  async assign(alertId, analystId) {
    const { rows } = await db.query(
      'UPDATE fraud_alert SET assigned_analyst = $1 WHERE alert_id = $2 RETURNING *',
      [analystId, alertId]
    );
    return rows[0] || null;
  },

  async countByStatus() {
    const { rows } = await db.query(
      'SELECT status, COUNT(*) FROM fraud_alert GROUP BY status'
    );
    return rows;
  },
};

module.exports = FraudAlert;
