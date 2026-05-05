const crypto = require('crypto');

// New nonce each startup — all existing JWTs become invalid when server restarts
const _startupNonce = crypto.randomBytes(16).toString('hex');

module.exports = {
  secret:    (process.env.JWT_SECRET || 'securebank_default_secret_change_me') + _startupNonce,
  expiresIn: process.env.JWT_EXPIRES_IN || '8h',
};
