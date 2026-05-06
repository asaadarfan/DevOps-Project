const db = require('../config/database');

const Staff = {
  /**
   * Find staff by email, JOIN staff_auth for password_hash
   * and lkp_staff_role for role_code (aliased as 'role').
   * Required for staff login.
   */
  async findByEmail(email) {
    const { rows } = await db.query(
      `SELECT s.*, sa.password_hash, r.role_code AS role
       FROM bank_staff s
       JOIN staff_auth    sa ON sa.staff_id = s.staff_id
       JOIN lkp_staff_role r ON r.role_id   = s.role_id
       WHERE s.email = $1`,
      [email]
    );
    return rows[0] || null;
  },

  async findById(id) {
    const { rows } = await db.query(
      `SELECT s.staff_id, s.first_name, s.last_name, s.email, s.phone,
              r.role_code AS role, s.is_active, s.created_at,
              b.name AS branch_name
       FROM bank_staff s
       JOIN lkp_staff_role r ON r.role_id = s.role_id
       LEFT JOIN branch b ON s.branch_id = b.branch_id
       WHERE s.staff_id = $1`,
      [id]
    );
    return rows[0] || null;
  },

  /**
   * Create a new staff member AND their auth record.
   * Accepts role_code (e.g. 'TELLER') and resolves it to role_id.
   */
  async create({ first_name, last_name, email, password_hash, phone, role, branch_id }) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Resolve role_code → role_id
      const { rows: roleRows } = await client.query(
        `SELECT role_id FROM lkp_staff_role WHERE UPPER(role_code) = UPPER($1)`,
        [role]
      );
      if (!roleRows.length) throw new Error(`Unknown role: ${role}`);
      const role_id = roleRows[0].role_id;

      // Insert staff identity
      const { rows } = await client.query(
        `INSERT INTO bank_staff (first_name, last_name, email, phone, role_id, branch_id)
         VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING staff_id, first_name, last_name, email, branch_id, created_at`,
        [first_name, last_name, email, phone, role_id, branch_id]
      );
      const staff = rows[0];
      staff.role = role; // attach for caller convenience

      // Insert credentials into staff_auth
      await client.query(
        `INSERT INTO staff_auth (staff_id, password_hash) VALUES ($1, $2)`,
        [staff.staff_id, password_hash]
      );

      await client.query('COMMIT');
      return staff;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },

  async findAll() {
    const { rows } = await db.query(
      `SELECT s.staff_id, s.first_name, s.last_name, s.email, s.phone,
              r.role_code AS role, s.is_active, s.created_at,
              b.name AS branch_name
       FROM bank_staff s
       JOIN lkp_staff_role r ON r.role_id = s.role_id
       LEFT JOIN branch b ON s.branch_id = b.branch_id
       ORDER BY s.created_at DESC`
    );
    return rows;
  },

  async findByRole(role) {
    const { rows } = await db.query(
      `SELECT s.staff_id, s.first_name, s.last_name, s.email,
              r.role_code AS role, s.branch_id
       FROM bank_staff s
       JOIN lkp_staff_role r ON r.role_id = s.role_id
       WHERE UPPER(r.role_code) = UPPER($1) AND s.is_active = TRUE`,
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
       RETURNING staff_id, first_name, last_name, email, is_active`,
      [...values, id]
    );
    return rows[0] || null;
  },

  async deactivate(id) {
    await db.query('UPDATE bank_staff SET is_active = FALSE WHERE staff_id = $1', [id]);
  },
};

module.exports = Staff;
