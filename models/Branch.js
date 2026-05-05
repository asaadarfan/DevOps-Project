const db = require('../config/database');

const Branch = {
  async findAll() {
    const { rows } = await db.query(
      `SELECT b.*, s.first_name || ' ' || s.last_name AS manager_name
       FROM branch b
       LEFT JOIN bank_staff s ON b.manager_id = s.staff_id
       ORDER BY b.branch_id`
    );
    return rows;
  },

  async findById(id) {
    const { rows } = await db.query(
      `SELECT b.*, s.first_name || ' ' || s.last_name AS manager_name
       FROM branch b
       LEFT JOIN bank_staff s ON b.manager_id = s.staff_id
       WHERE b.branch_id = $1`,
      [id]
    );
    return rows[0] || null;
  },

  async create({ name, address, city, phone }) {
    const { rows } = await db.query(
      'INSERT INTO branch (name, address, city, phone) VALUES ($1,$2,$3,$4) RETURNING *',
      [name, address, city, phone]
    );
    return rows[0];
  },

  async update(id, fields) {
    const keys   = Object.keys(fields);
    const values = Object.values(fields);
    const setClause = keys.map((k, i) => `${k} = $${i + 1}`).join(', ');
    const { rows } = await db.query(
      `UPDATE branch SET ${setClause} WHERE branch_id = $${keys.length + 1} RETURNING *`,
      [...values, id]
    );
    return rows[0] || null;
  },

  async countStaff(branchId) {
    const { rows } = await db.query(
      'SELECT COUNT(*) FROM bank_staff WHERE branch_id = $1 AND is_active = TRUE',
      [branchId]
    );
    return parseInt(rows[0].count);
  },

  async countAccounts(branchId) {
    const { rows } = await db.query(
      "SELECT COUNT(*) FROM account WHERE branch_id = $1 AND status = 'active'",
      [branchId]
    );
    return parseInt(rows[0].count);
  },
};

module.exports = Branch;
