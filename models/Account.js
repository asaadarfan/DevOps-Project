const db = require('../config/database');

const Account = {
  async findById(id) {
    const { rows } = await db.query(
      'SELECT * FROM account WHERE account_id = $1',
      [id]
    );
    return rows[0] || null;
  },

  async findByUserId(userId) {
    const { rows } = await db.query(
      `SELECT a.*, b.name AS branch_name
       FROM account a
       JOIN branch b ON a.branch_id = b.branch_id
       WHERE a.user_id = $1
       ORDER BY a.created_at DESC`,
      [userId]
    );
    return rows;
  },

  async findByNumber(accountNumber) {
    const { rows } = await db.query(
      'SELECT * FROM account WHERE account_number = $1',
      [accountNumber]
    );
    return rows[0] || null;
  },

  async findByUserPhone(phone) {
    const { rows } = await db.query(
      `SELECT a.* FROM account a
       JOIN users u ON a.user_id = u.user_id
       WHERE u.phone = $1 AND a.status = 'active'
       ORDER BY a.created_at ASC
       LIMIT 1`,
      [phone]
    );
    return rows[0] || null;
  },

  async create({ user_id, branch_id, account_type, balance = 0, created_by_staff }) {
    const { rows } = await db.query(
      `INSERT INTO account (user_id, branch_id, account_type, balance, created_by_staff)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING *`,
      [user_id, branch_id, account_type, balance, created_by_staff]
    );
    return rows[0];
  },

  async updateBalance(accountId, newBalance, client = db) {
    const { rows } = await client.query(
      'UPDATE account SET balance = $1 WHERE account_id = $2 RETURNING *',
      [newBalance, accountId]
    );
    return rows[0];
  },

  async updateStatus(accountId, status) {
    const { rows } = await db.query(
      'UPDATE account SET status = $1 WHERE account_id = $2 RETURNING *',
      [status, accountId]
    );
    return rows[0];
  },

  async findAll({ page = 1, limit = 20 } = {}) {
    const offset = (page - 1) * limit;
    const { rows } = await db.query(
      `SELECT a.account_id, a.account_number, a.account_type, a.balance, a.status, a.created_at,
              u.first_name || ' ' || u.last_name AS owner_name, u.email,
              b.name AS branch_name
       FROM account a
       JOIN users u  ON a.user_id   = u.user_id
       JOIN branch b ON a.branch_id = b.branch_id
       ORDER BY a.created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    return rows;
  },

  async countAll() {
    const { rows } = await db.query('SELECT COUNT(*) FROM account');
    return parseInt(rows[0].count);
  },

  async totalBalance() {
    const { rows } = await db.query('SELECT SUM(balance) AS total FROM account WHERE status = $1', ['active']);
    return parseFloat(rows[0].total || 0);
  },
};

module.exports = Account;
