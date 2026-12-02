const crypto = require("crypto");

// Sensitive headers that must never appear in logs
const SENSITIVE_HEADERS = [
  "authorization",
  "cookie",
  "set-cookie"
];

// Replace sensitive header values before they can be logged
function redactHeaders(headers = {}) {
  const safeHeaders = { ...headers };

  for (const header of Object.keys(safeHeaders)) {
    if (SENSITIVE_HEADERS.includes(header.toLowerCase())) {
      safeHeaders[header] = "[REDACTED]";
    }
  }

  return safeHeaders;
}

// Generate a unique correlation ID for each request
function requestId(req, res, next) {
  const correlationId = crypto.randomUUID();

  req.correlationId = correlationId;
  res.setHeader("X-Correlation-ID", correlationId);

  next();
}

// Log safe request information without exposing sensitive headers
function logError(req, res, status) {
  const safeRequestHeaders = redactHeaders(req.headers);
  const safeResponseHeaders = redactHeaders(res.getHeaders());

  console.error({
    method: req.method,
    path: req.path,
    status,
    correlationId: req.correlationId,
    userAgent: safeRequestHeaders["user-agent"],
    contentType: safeRequestHeaders["content-type"],
    responseContentType: safeResponseHeaders["content-type"]
  });
}

module.exports = {
  redactHeaders,
  requestId,
  logError
};
