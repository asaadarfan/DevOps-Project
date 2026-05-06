const db = require('../config/database');

const Account = {
  async findById(id) {
    const { rows } = await db.query(
      `SELECT a.*,
              at.type_code   AS account_type,
              ast.status_code AS status
       FROM account a
       JOIN lkp_account_type   at  ON at.type_id   = a.account_type_id
       JOIN lkp_account_status ast ON ast.status_id = a.account_status_id
       WHERE a.account_id = $1`,
      [id]
    );
    return rows[0] || null;
  },

  async findByUserId(userId) {
    const { rows } = await db.query(
      `SELECT a.*,
              at.type_code   AS account_type,
              at.type_name,
              ast.status_code AS status,
              ast.status_name,
              b.name AS branch_name
       FROM account a
       JOIN lkp_account_type   at  ON at.type_id   = a.account_type_id
       JOIN lkp_account_status ast ON ast.status_id = a.account_status_id
       JOIN branch b ON a.branch_id = b.branch_id
       WHERE a.user_id = $1
       ORDER BY a.created_at DESC`,
      [userId]
    );
    return rows;
  },

  async findByNumber(accountNumber) {
    const { rows } = await db.query(
      `SELECT a.*,
              at.type_code   AS account_type,
              ast.status_code AS status
       FROM account a
       JOIN lkp_account_type   at  ON at.type_id   = a.account_type_id
       JOIN lkp_account_status ast ON ast.status_id = a.account_status_id
       WHERE a.account_number = $1`,
      [accountNumber]
    );
    return rows[0] || null;
  },

  async findByUserPhone(phone) {
    const { rows } = await db.query(
      `SELECT a.*,
              at.type_code   AS account_type,
              ast.status_code AS status
       FROM account a
       JOIN users u ON a.user_id = u.user_id
       JOIN lkp_account_type   at  ON at.type_id   = a.account_type_id
       JOIN lkp_account_status ast ON ast.status_id = a.account_status_id
       WHERE u.phone = $1 AND ast.status_code = 'ACTIVE'
       ORDER BY a.created_at ASC
       LIMIT 1`,
      [phone]
    );
    return rows[0] || null;
  },

  /**
   * Create an account. Accepts account_type as a type_code string
   * (e.g. 'SAVINGS', 'CURRENT') and resolves it to account_type_id.
   * account_status_id defaults to ACTIVE.
   */
  async create({ user_id, branch_id, account_type, balance = 0, created_by_staff }) {
    // Resolve type_code → type_id
    const { rows: typeRows } = await db.query(
      `SELECT type_id FROM lkp_account_type WHERE UPPER(type_code) = UPPER($1)`,
      [account_type]
    );
    if (!typeRows.length) throw new Error(`Unknown account type: ${account_type}`);
    const account_type_id = typeRows[0].type_id;

    // Resolve 'ACTIVE' → status_id
    const { rows: statusRows } = await db.query(
      `SELECT status_id FROM lkp_account_status WHERE status_code = 'ACTIVE'`
    );
    const account_status_id = statusRows[0].status_id;

    const { rows } = await db.query(
      `INSERT INTO account (user_id, branch_id, account_type_id, account_status_id, balance, created_by_staff)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [user_id, branch_id, account_type_id, account_status_id, balance, created_by_staff]
    );
    return rows[0];
  },

  async updateBalance(accountId, newBalance, client = db) {
    const { rows } = await client.query(
      'UPDATE account SET balance = $1, updated_at = NOW() WHERE account_id = $2 RETURNING *',
      [newBalance, accountId]
    );
    return rows[0];
  },

  async updateStatus(accountId, statusCode) {
    // Resolve status_code → status_id
    const { rows: statusRows } = await db.query(
      `SELECT status_id FROM lkp_account_status WHERE UPPER(status_code) = UPPER($1)`,
      [statusCode]
    );
    if (!statusRows.length) throw new Error(`Unknown status: ${statusCode}`);

    const { rows } = await db.query(
      'UPDATE account SET account_status_id = $1, updated_at = NOW() WHERE account_id = $2 RETURNING *',
      [statusRows[0].status_id, accountId]
    );
    return rows[0];
  },

  async findAll({ page = 1, limit = 20 } = {}) {
    const offset = (page - 1) * limit;
    const { rows } = await db.query(
      `SELECT a.account_id, a.account_number, at.type_name AS account_type,
              a.balance, ast.status_name AS status, a.created_at,
              u.first_name || ' ' || u.last_name AS owner_name, u.email,
              b.name AS branch_name
       FROM account a
       JOIN users u  ON a.user_id   = u.user_id
       JOIN branch b ON a.branch_id = b.branch_id
       JOIN lkp_account_type   at  ON at.type_id   = a.account_type_id
       JOIN lkp_account_status ast ON ast.status_id = a.account_status_id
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
    const { rows } = await db.query(
      `SELECT COALESCE(SUM(a.balance), 0) AS total
       FROM account a
       JOIN lkp_account_status ast ON ast.status_id = a.account_status_id
       WHERE ast.status_code = 'ACTIVE'`
    );
    return parseFloat(rows[0].total || 0);
  },
};

module.exports = Account;
