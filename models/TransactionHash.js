const db = require('../config/database');

const TransactionHash = {
  async findByTransactionId(txnId) {
    const { rows } = await db.query(
      'SELECT * FROM transaction_hash WHERE transaction_id = $1',
      [txnId]
    );
    return rows[0] || null;
  },

  async getLatest() {
    const { rows } = await db.query(
      'SELECT * FROM transaction_hash ORDER BY hash_sequence DESC LIMIT 1'
    );
    return rows[0] || null;
  },

  async getNextSequence() {
    const latest = await this.getLatest();
    return latest ? latest.hash_sequence + 1 : 1;
  },

  async create({ transaction_id, current_hash, previous_hash, hash_sequence }, client = db) {
    const { rows } = await client.query(
      `INSERT INTO transaction_hash (transaction_id, current_hash, previous_hash, hash_sequence)
       VALUES ($1,$2,$3,$4)
       RETURNING *`,
      [transaction_id, current_hash, previous_hash, hash_sequence]
    );
    return rows[0];
  },

  /** Fetch the full chain in sequence order for integrity verification */
  async getFullChain() {
    const { rows } = await db.query(
      `SELECT th.*, t.amount, t.from_account_id, t.to_account_id, t.created_at AS txn_created_at
       FROM transaction_hash th
       JOIN transaction t ON th.transaction_id = t.transaction_id
       ORDER BY th.hash_sequence ASC`
    );
    return rows;
  },

  async countChain() {
    const { rows } = await db.query('SELECT COUNT(*) FROM transaction_hash');
    return parseInt(rows[0].count);
  },
};

module.exports = TransactionHash;
