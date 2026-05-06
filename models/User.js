const db = require('../config/database');

const User = {
  /**
   * Find user by email, JOIN user_auth to include password_hash.
   * Required for login — bcrypt.compare needs the hash.
   */
  async findByEmail(email) {
    const { rows } = await db.query(
      `SELECT u.*, ua.password_hash
       FROM users u
       JOIN user_auth ua ON ua.user_id = u.user_id
       WHERE u.email = $1`,
      [email]
    );
    return rows[0] || null;
  },

  async findById(id) {
    const { rows } = await db.query(
      `SELECT user_id, first_name, last_name, email, phone, national_id,
              date_of_birth, branch_id, is_active, created_at
       FROM users WHERE user_id = $1`,
      [id]
    );
    return rows[0] || null;
  },

  /**
   * Create a new user AND their auth record (password_hash).
   * Schema splits identity (users) from credentials (user_auth) for BCNF.
   */
  async create({ first_name, last_name, email, password_hash, phone, address, national_id, date_of_birth, branch_id }) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Insert into users table (no password_hash column here)
      const { rows } = await client.query(
        `INSERT INTO users (first_name, last_name, email, phone, national_id, date_of_birth, branch_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING user_id, first_name, last_name, email, branch_id, created_at`,
        [first_name, last_name, email, phone, national_id, date_of_birth, branch_id]
      );
      const user = rows[0];

      // Insert credentials into user_auth table
      await client.query(
        `INSERT INTO user_auth (user_id, password_hash) VALUES ($1, $2)`,
        [user.user_id, password_hash]
      );

      await client.query('COMMIT');
      return user;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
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
