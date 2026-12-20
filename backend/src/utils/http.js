// HTTP helpers: an error type with a status code, an async route wrapper,
// and input validators that throw 400s.

// Error carrying an HTTP status, turned into a JSON response by errorHandler.
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Express 4 does not catch rejected promises; this passes them to next().
const wrap = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Throws 400 unless value is a UUID.
function requireUuid(value, name) {
  if (!UUID_RE.test(String(value))) throw new HttpError(400, `${name} must be a valid UUID`);
  return value;
}

// Throws 400 unless value is one of the allowed options. Empty values fall back to the default.
function requireOneOf(value, options, name, fallback) {
  if (value === undefined || value === '') return fallback;
  if (!options.includes(value)) {
    throw new HttpError(400, `${name} must be one of: ${options.join(', ')}`);
  }
  return value;
}

// Unknown routes.
function notFound(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` });
}

// Last middleware: sends every error as { error }. Unexpected errors become 500s.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // Malformed JSON body from express.json()
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' });
  }
  const status = err.status || 500;
  if (status === 500) console.error('[api]', err);
  res.status(status).json({ error: status === 500 ? 'Internal server error' : err.message });
}

module.exports = { HttpError, wrap, requireUuid, requireOneOf, notFound, errorHandler };
