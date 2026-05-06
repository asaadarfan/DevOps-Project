const db = require('../config/database');

const Transaction = {
  async findById(id) {
    const { rows } = await db.query(
      'SELECT * FROM vw_transaction_detail WHERE transaction_id = $1',
      [id]
    );
    return rows[0] || null;
  },

  /**
   * Create a transaction. Accepts type_code (e.g. 'DEPOSIT') and status_code
   * (e.g. 'SUCCESS') strings and resolves to FK IDs.
   */
  async create({ from_account_id, to_account_id, amount, transaction_type, status = 'PENDING', initiated_by_user, initiated_by_staff, description }, client = db) {
    // Resolve type_code → type_id
    const { rows: typeRows } = await client.query(
      `SELECT type_id FROM lkp_transaction_type WHERE UPPER(type_code) = UPPER($1)`,
      [transaction_type]
    );
    if (!typeRows.length) throw new Error(`Unknown transaction type: ${transaction_type}`);
    const transaction_type_id = typeRows[0].type_id;

    // Resolve status_code → status_id
    const { rows: statusRows } = await client.query(
      `SELECT status_id FROM lkp_transaction_status WHERE UPPER(status_code) = UPPER($1)`,
      [status]
    );
    if (!statusRows.length) throw new Error(`Unknown transaction status: ${status}`);
    const transaction_status_id = statusRows[0].status_id;

    const { rows } = await client.query(
      `INSERT INTO transaction
         (from_account_id, to_account_id, amount, transaction_type_id,
          transaction_status_id, initiated_by_user, initiated_by_staff,
          description, processed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, NOW())
       RETURNING *`,
      [from_account_id || null, to_account_id || null, amount, transaction_type_id,
       transaction_status_id, initiated_by_user, initiated_by_staff, description]
    );
    return rows[0];
  },

  async updateStatus(transactionId, statusCode, client = db) {
    // Resolve status_code → status_id
    const { rows: statusRows } = await client.query(
      `SELECT status_id FROM lkp_transaction_status WHERE UPPER(status_code) = UPPER($1)`,
      [statusCode]
    );
    if (!statusRows.length) throw new Error(`Unknown status: ${statusCode}`);

    const { rows } = await client.query(
      'UPDATE transaction SET transaction_status_id = $1 WHERE transaction_id = $2 RETURNING *',
      [statusRows[0].status_id, transactionId]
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
    if (status) { params.push(status); baseQuery += ` AND transaction_status = $${params.length}`; }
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
      `SELECT COUNT(*) FROM transaction t
       JOIN lkp_transaction_status ts ON ts.status_id = t.transaction_status_id
       WHERE (t.from_account_id = $1 OR t.to_account_id = $1)
         AND ts.status_code = 'SUCCESS'
         AND t.created_at >= NOW() - ($2 || ' minutes')::INTERVAL`,
      [accountId, windowMinutes]
    );
    return parseInt(rows[0].count);
  },

  async recentTransfersByAccount(accountId, windowMinutes) {
    const { rows } = await db.query(
      `SELECT COUNT(*) FROM transaction t
       JOIN lkp_transaction_type   tt ON tt.type_id   = t.transaction_type_id
       JOIN lkp_transaction_status ts ON ts.status_id = t.transaction_status_id
       WHERE t.from_account_id = $1
         AND tt.type_code = 'TRANSFER'
         AND ts.status_code = 'SUCCESS'
         AND t.created_at >= NOW() - ($2 || ' minutes')::INTERVAL`,
      [accountId, windowMinutes]
    );
    return parseInt(rows[0].count);
  },

  async dailySummary(date) {
    const { rows } = await db.query(
      `SELECT tt.type_name AS transaction_type, ts.status_name AS status,
              COUNT(*) AS count, SUM(t.amount) AS total_amount
       FROM transaction t
       JOIN lkp_transaction_type   tt ON tt.type_id   = t.transaction_type_id
       JOIN lkp_transaction_status ts ON ts.status_id = t.transaction_status_id
       WHERE DATE(t.created_at) = $1
       GROUP BY tt.type_name, ts.status_name`,
      [date]
    );
    return rows;
  },
};

module.exports = Transaction;
