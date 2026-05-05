const { verifyChain }  = require('../services/hashChain');
const TransactionHash  = require('../models/TransactionHash');
const { ok, fail }     = require('../utils/helpers');

// GET /api/hash/verify  — full chain integrity check
async function verifyIntegrity(req, res) {
  try {
    const result = await verifyChain();
    const statusCode = result.valid ? 200 : 200; // always 200, flag via .valid
    return ok(res, result, statusCode);
  } catch (err) {
    console.error('verifyIntegrity:', err);
    return fail(res, 'Integrity check failed', 500);
  }
}

// GET /api/hash/:txnId  — single transaction hash record
async function getHashForTransaction(req, res) {
  try {
    const record = await TransactionHash.findByTransactionId(req.params.txnId);
    if (!record) return fail(res, 'Hash record not found', 404);
    return ok(res, record);
  } catch (err) {
    console.error('getHashForTransaction:', err);
    return fail(res, 'Failed to retrieve hash', 500);
  }
}

// GET /api/hash/chain  — full chain listing (paginated)
async function getChain(req, res) {
  try {
    const chain = await TransactionHash.getFullChain();
    return ok(res, { totalLinks: chain.length, chain });
  } catch (err) {
    console.error('getChain:', err);
    return fail(res, 'Failed to retrieve chain', 500);
  }
}

module.exports = { verifyIntegrity, getHashForTransaction, getChain };
