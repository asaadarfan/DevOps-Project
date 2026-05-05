const { validationResult } = require('express-validator');
const { fail } = require('../utils/helpers');

/** Express-validator error collector middleware */
function handleValidationErrors(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return fail(res, errors.array()[0].msg, 422);
  }
  next();
}

module.exports = { handleValidationErrors };
