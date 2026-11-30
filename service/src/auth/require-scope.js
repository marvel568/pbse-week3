// Layer 2 middleware
// Responsibility: Compares the token's scopes with the operation's scope.
// Why it is separate: Testable without a database

const { unauthorized, forbidden } = require("../problem");

// Middleware that checks whether the requester has the required scope
function requireScope(...needed) {

    // Return an Express middleware function
    return (req, res, next) => {

        // Check whether the requester is authenticated and return if unauthorized
        if (!req.principal) {
            return unauthorized(res, "invalid_token");
        }

        // Get the scopes belonging to the authenticated requester
        const granted = req.principal.scopes || [];

        // Check whether the requester has every required scope
        const hasAllScopes = needed.every(
            (scope) => granted.includes(scope)
        );

        // Reject and return the request if any required scope is missing
        if (!hasAllScopes) {
            return forbidden(res, needed);
        }

        return next();  // Continue if all required scopes are present
    };
}

// Export the middleware for use in API routes
module.exports = { requireScope };