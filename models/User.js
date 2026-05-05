const db = require('../config/database');

const User = {
  async findByEmail(email) {
    const { rows } = await db.query(
      'SELECT * FROM users WHERE email = $1',
      [email]
    );
    return rows[0] || null;
  },

  async findById(id) {
    const { rows } = await db.query(
      'SELECT user_id, first_name, last_name, email, phone, address, national_id, date_of_birth, branch_id, is_active, created_at FROM users WHERE user_id = $1',
      [id]
    );
    return rows[0] || null;
  },

  async create({ first_name, last_name, email, password_hash, phone, address, national_id, date_of_birth, branch_id }) {
    const { rows } = await db.query(
      `INSERT INTO users (first_name, last_name, email, password_hash, phone, address, national_id, date_of_birth, branch_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING user_id, first_name, last_name, email, branch_id, created_at`,
      [first_name, last_name, email, password_hash, phone, address, national_id, date_of_birth, branch_id]
    );
    return rows[0];
  },

  async findAll({ page = 1, limit = 20 } = {}) {
    const offset = (page - 1) * limit;
    const { rows } = await db.query(
      `SELECT u.user_id, u.first_name, u.last_name, u.email, u.phone,
              u.is_active, u.created_at, b.name AS branch_name
       FROM users u
       LEFT JOIN branch b ON u.branch_id = b.branch_id
       ORDER BY u.created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    return rows;
  },

  async countAll() {
    const { rows } = await db.query('SELECT COUNT(*) FROM users');
    return parseInt(rows[0].count);
  },

  async update(id, fields) {
    const keys   = Object.keys(fields);
    const values = Object.values(fields);
    const setClause = keys.map((k, i) => `${k} = $${i + 1}`).join(', ');
    const { rows } = await db.query(
      `UPDATE users SET ${setClause} WHERE user_id = $${keys.length + 1}
       RETURNING user_id, first_name, last_name, email, phone, is_active`,
      [...values, id]
    );
    return rows[0] || null;
  },

  async deactivate(id) {
    await db.query('UPDATE users SET is_active = FALSE WHERE user_id = $1', [id]);
  },
};

module.exports = User;
