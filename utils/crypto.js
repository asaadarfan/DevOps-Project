const crypto = require('crypto');

/**
 * Compute SHA-256 hash (hex) for a transaction chain link.
 * Input: concatenated string of tx fields + previous hash.
 */
function computeTransactionHash(transactionId, amount, timestamp, fromAccountId, toAccountId, previousHash) {
  const data = [
    String(transactionId),
    String(amount),
    String(timestamp),
    String(fromAccountId  ?? 'null'),
    String(toAccountId    ?? 'null'),
    String(previousHash   ?? 'null'),
  ].join('|');

  return crypto.createHash('sha256').update(data).digest('hex');
}

/** Generic SHA-256 of any string */
function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

/** Deterministic device fingerprint from IP + user-agent */
function buildDeviceFingerprint(ip, userAgent) {
  return sha256(`${ip}||${userAgent || ''}`).slice(0, 32);
}

module.exports = { computeTransactionHash, sha256, buildDeviceFingerprint };
