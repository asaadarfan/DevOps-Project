const db = require('../config/database');

const Transaction = {
  async findById(id) {
    const { rows } = await db.query(
      'SELECT * FROM vw_transaction_detail WHERE transaction_id = $1',
      [id]
    );
    return rows[0] || null;
  },

  async create({ from_account_id, to_account_id, amount, transaction_type, status = 'pending', initiated_by_user, initiated_by_staff, description }, client = db) {
    const { rows } = await client.query(
      `INSERT INTO transaction (from_account_id, to_account_id, amount, transaction_type,
                                 status, initiated_by_user, initiated_by_staff, description)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [from_account_id, to_account_id, amount, transaction_type, status,
       initiated_by_user, initiated_by_staff, description]
    );
    return rows[0];
  },

  async updateStatus(transactionId, status, client = db) {
    const { rows } = await client.query(
      'UPDATE transaction SET status = $1 WHERE transaction_id = $2 RETURNING *',
      [status, transactionId]
    );
    return rows[0];
  },

  async findByAccountId(accountId, limit = 50) {
    const { rows } = await db.query(
      `SELECT * FROM vw_transaction_detail
       WHERE from_account_number = (SELECT account_number FROM account WHERE account_id = $1)
          OR to_account_number   = (SELECT account_number FROM account WHERE account_id = $1)
       ORDER BY created_at DESC
       LIMIT $2`,
      [accountId, limit]
    );
    return rows;
  },

  async findByUserId(userId, limit = 50) {
    const { rows } = await db.query(
      `SELECT t.* FROM vw_transaction_detail t
       JOIN account a ON a.account_number IN (t.from_account_number, t.to_account_number)
       WHERE a.user_id = $1
       ORDER BY t.created_at DESC
       LIMIT $2`,
      [userId, limit]
    );
    return rows;
  },

  async findAll({ page = 1, limit = 20, status, type } = {}) {
    const offset  = (page - 1) * limit;
    let baseQuery = 'SELECT * FROM vw_transaction_detail WHERE 1=1';
    const params  = [];
    if (status) { params.push(status); baseQuery += ` AND status = $${params.length}`; }
    if (type)   { params.push(type);   baseQuery += ` AND transaction_type = $${params.length}`; }
    params.push(limit, offset);
    baseQuery += ` ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`;
    const { rows } = await db.query(baseQuery, params);
    return rows;
  },

  async countAll() {
    const { rows } = await db.query('SELECT COUNT(*) FROM transaction');
    return parseInt(rows[0].count);
  },

  async recentByAccount(accountId, windowMinutes) {
    const { rows } = await db.query(
      `SELECT COUNT(*) FROM transaction
       WHERE (from_account_id = $1 OR to_account_id = $1)
         AND status = 'success'
         AND created_at >= NOW() - ($2 || ' minutes')::INTERVAL`,
      [accountId, windowMinutes]
    );
    return parseInt(rows[0].count);
  },

  async recentTransfersByAccount(accountId, windowMinutes) {
    const { rows } = await db.query(
      `SELECT COUNT(*) FROM transaction
       WHERE from_account_id = $1
         AND transaction_type = 'transfer'
         AND status = 'success'
         AND created_at >= NOW() - ($2 || ' minutes')::INTERVAL`,
      [accountId, windowMinutes]
    );
    return parseInt(rows[0].count);
  },

  async dailySummary(date) {
    const { rows } = await db.query(
      `SELECT transaction_type, status, COUNT(*) AS count, SUM(amount) AS total_amount
       FROM transaction
       WHERE DATE(created_at) = $1
       GROUP BY transaction_type, status`,
      [date]
    );
    return rows;
  },
};

module.exports = Transaction;
