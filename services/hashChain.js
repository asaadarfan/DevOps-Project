const { computeTransactionHash } = require('../utils/crypto');
const TransactionHash = require('../models/TransactionHash');

/**
 * Append a new link to the hash chain for a committed transaction.
 * Must be called immediately after a successful transaction insert.
 */
async function appendHash(transaction, client) {
  const latest   = await TransactionHash.getLatest();
  const prevHash = latest ? latest.current_hash : null;
  const sequence = latest ? latest.hash_sequence + 1 : 1;

  const currentHash = computeTransactionHash(
    transaction.transaction_id,
    transaction.amount,
    transaction.created_at,
    transaction.from_account_id,
    transaction.to_account_id,
    prevHash
  );

  return TransactionHash.create(
    {
      transaction_id: transaction.transaction_id,
      current_hash:   currentHash,
      previous_hash:  prevHash,
      hash_sequence:  sequence,
    },
    client
  );
}

/**
 * Walk the entire chain and recompute every hash.
 * Returns { valid: bool, totalLinks, brokenAt: hash_sequence | null, details: [] }
 */
async function verifyChain() {
  const chain = await TransactionHash.getFullChain();
  const details = [];
  let brokenAt = null;

  for (let i = 0; i < chain.length; i++) {
    const link     = chain[i];
    const expected = computeTransactionHash(
      link.transaction_id,
      link.amount,
      link.txn_created_at,
      link.from_account_id,
      link.to_account_id,
      link.previous_hash
    );

    const intact = expected === link.current_hash;
    details.push({
      hash_sequence:  link.hash_sequence,
      transaction_id: link.transaction_id,
      stored_hash:    link.current_hash,
      computed_hash:  expected,
      intact,
    });

    if (!intact && brokenAt === null) brokenAt = link.hash_sequence;
  }

  return {
    valid:      brokenAt === null,
    totalLinks: chain.length,
    brokenAt,
    details,
  };
}

module.exports = { appendHash, verifyChain };
