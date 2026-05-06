const db = require('../config/database');

const TransactionLog = {
  async create({ transaction_id, action, performed_by_user, performed_by_staff, notes }, client = db) {
    const { rows } = await client.query(
      `INSERT INTO transaction_log (transaction_id, action, performed_by_user, performed_by_staff, notes)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING *`,
      [transaction_id, action, performed_by_user, performed_by_staff, notes]
    );
    return rows[0];
  },

  async findByTransactionId(txnId) {
    const { rows } = await db.query(
      `SELECT tl.*,
              u.first_name || ' ' || u.last_name  AS user_name,
              s.first_name || ' ' || s.last_name  AS staff_name
       FROM transaction_log tl
       LEFT JOIN users      u ON tl.performed_by_user  = u.user_id
       LEFT JOIN bank_staff s ON tl.performed_by_staff = s.staff_id
       WHERE tl.transaction_id = $1
       ORDER BY tl.created_at ASC`,
      [txnId]
    );
    return rows;
  },

  async findAll({ page = 1, limit = 50, action } = {}) {
    const offset = (page - 1) * limit;
    let q = `
      SELECT tl.*, t.amount, tt.type_name AS transaction_type,
             u.first_name || ' ' || u.last_name  AS user_name,
             s.first_name || ' ' || s.last_name  AS staff_name
      FROM transaction_log tl
      JOIN transaction     t  ON tl.transaction_id    = t.transaction_id
      JOIN lkp_transaction_type tt ON tt.type_id      = t.transaction_type_id
      LEFT JOIN users      u  ON tl.performed_by_user = u.user_id
      LEFT JOIN bank_staff s  ON tl.performed_by_staff = s.staff_id
      WHERE 1=1`;
    const params = [];
    if (action) { params.push(action); q += ` AND tl.action = $${params.length}`; }
    params.push(limit, offset);
    q += ` ORDER BY tl.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`;
    const { rows } = await db.query(q, params);
    return rows;
  },
};

module.exports = TransactionLog;
