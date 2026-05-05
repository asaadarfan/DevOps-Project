const db = require('../config/database');

const Staff = {
  async findByEmail(email) {
    const { rows } = await db.query(
      'SELECT * FROM bank_staff WHERE email = $1',
      [email]
    );
    return rows[0] || null;
  },

  async findById(id) {
    const { rows } = await db.query(
      `SELECT s.staff_id, s.first_name, s.last_name, s.email, s.phone, s.role,
              s.is_active, s.created_at, b.name AS branch_name
       FROM bank_staff s
       LEFT JOIN branch b ON s.branch_id = b.branch_id
       WHERE s.staff_id = $1`,
      [id]
    );
    return rows[0] || null;
  },

  async create({ first_name, last_name, email, password_hash, phone, role, branch_id }) {
    const { rows } = await db.query(
      `INSERT INTO bank_staff (first_name, last_name, email, password_hash, phone, role, branch_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING staff_id, first_name, last_name, email, role, branch_id, created_at`,
      [first_name, last_name, email, password_hash, phone, role, branch_id]
    );
    return rows[0];
  },

  async findAll() {
    const { rows } = await db.query(
      `SELECT s.staff_id, s.first_name, s.last_name, s.email, s.phone, s.role,
              s.is_active, s.created_at, b.name AS branch_name
       FROM bank_staff s
       LEFT JOIN branch b ON s.branch_id = b.branch_id
       ORDER BY s.created_at DESC`
    );
    return rows;
  },

  async findByRole(role) {
    const { rows } = await db.query(
      'SELECT staff_id, first_name, last_name, email, role, branch_id FROM bank_staff WHERE role = $1 AND is_active = TRUE',
      [role]
    );
    return rows;
  },

  async update(id, fields) {
    const keys   = Object.keys(fields);
    const values = Object.values(fields);
    const setClause = keys.map((k, i) => `${k} = $${i + 1}`).join(', ');
    const { rows } = await db.query(
      `UPDATE bank_staff SET ${setClause} WHERE staff_id = $${keys.length + 1}
       RETURNING staff_id, first_name, last_name, email, role, is_active`,
      [...values, id]
    );
    return rows[0] || null;
  },

  async deactivate(id) {
    await db.query('UPDATE bank_staff SET is_active = FALSE WHERE staff_id = $1', [id]);
  },
};

module.exports = Staff;
