const db = require('../config/database');

const DeviceSession = {
  async create({ user_id, device_fingerprint, ip_address, user_agent }) {
    const { rows } = await db.query(
      `INSERT INTO device_session (user_id, device_fingerprint, ip_address, user_agent)
       VALUES ($1,$2,$3,$4)
       RETURNING *`,
      [user_id, device_fingerprint, ip_address, user_agent]
    );
    return rows[0];
  },

  async findActive(userId, deviceFingerprint) {
    const { rows } = await db.query(
      `SELECT * FROM device_session
       WHERE user_id = $1 AND device_fingerprint = $2 AND is_active = TRUE`,
      [userId, deviceFingerprint]
    );
    return rows[0] || null;
  },

  async isKnownDevice(userId, ip, fingerprint) {
    const { rows } = await db.query(
      `SELECT COUNT(*) FROM device_session
       WHERE user_id = $1 AND (ip_address::TEXT = $2 OR device_fingerprint = $3)`,
      [userId, ip, fingerprint]
    );
    return parseInt(rows[0].count) > 0;
  },

  async findByUserId(userId) {
    const { rows } = await db.query(
      'SELECT * FROM device_session WHERE user_id = $1 ORDER BY last_active DESC',
      [userId]
    );
    return rows;
  },

  async trust(sessionId) {
    await db.query(
      'UPDATE device_session SET is_trusted = TRUE WHERE session_id = $1',
      [sessionId]
    );
  },

  async deactivate(sessionId) {
    await db.query(
      'UPDATE device_session SET is_active = FALSE WHERE session_id = $1',
      [sessionId]
    );
  },

  async touch(userId, fingerprint) {
    await db.query(
      `UPDATE device_session SET last_active = NOW()
       WHERE user_id = $1 AND device_fingerprint = $2 AND is_active = TRUE`,
      [userId, fingerprint]
    );
  },
};

module.exports = DeviceSession;
