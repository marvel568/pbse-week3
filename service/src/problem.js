function sendProblem(res, { status, type, title, detail, instance, ...extensions }) {
  res
    .status(status)
    .type("application/problem+json")
    .json({
      type,
      title,
      status,
      ...(detail !== undefined ? { detail } : {}),
      ...(instance !== undefined ? { instance } : {}),
      ...extensions
    });
}

// Sends a 401 Unauthorized response
// Used when the access token is missing or invalid
function unauthorized(res, error = "invalid_token") {
  // Tell the client that Bearer token authentication failed
  res.set(
    "WWW-Authenticate",
    `Bearer error="${error}"`
  );

  // Send the Problem Details response
  return sendProblem(res, {
    status: 401,
    type: "https://api.example.com/problems/unauthenticated",
    title: "Unauthenticated"
    });
}

// Sends a 403 Forbidden response
// Used when the authenticated user lacks the required permissions
function forbidden(res, needed) {
  // Tell the client which permissions are required
  res.set(
    "WWW-Authenticate",
    `Bearer error="insufficient_scope", scope="${needed.join(" ")}"`
  );

  // Send the Problem Details response
  return sendProblem(res, {
    status: 403,
    type: "https://api.example.com/problems/insufficient-scope",
    title: "Insufficient scope"
  });
}

// Export all three helpers so other files can use them
module.exports = {
  sendProblem,
  unauthorized,
  forbidden
};