/** Standard success response */
function ok(res, data, statusCode = 200) {
  return res.status(statusCode).json({ success: true, data });
}

/** Standard error response */
function fail(res, message, statusCode = 400) {
  return res.status(statusCode).json({ success: false, error: message });
}

/** Paginate a raw SQL query result (applied after fetch) */
function paginate(rows, page = 1, limit = 20) {
  const p = Math.max(1, parseInt(page));
  const l = Math.min(100, Math.max(1, parseInt(limit)));
  const start = (p - 1) * l;
  return {
    data:       rows.slice(start, start + l),
    total:      rows.length,
    page:       p,
    limit:      l,
    totalPages: Math.ceil(rows.length / l),
  };
}

/** Extract client IP, handling proxies */
function getClientIp(req) {
  return (
    req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    '0.0.0.0'
  );
}

module.exports = { ok, fail, paginate, getClientIp };
