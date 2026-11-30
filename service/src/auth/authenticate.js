// Layer 1 middleware

const { verifyAccessToken } = require("./verify");  // Import the function that verifies an Auth0 access token
const { principalFrom } = require("./principal");   // Import the function that converts JWT claims into a principal.
const { unauthorized } = require("../problem");     // Import the helper that sends a 401 Unauthorized response.

// Authentication middleware, Its job is to identify the requester, not check their permissions
async function authenticate(req, res, next) {
    const header = req.headers.authorization ?? ""; // Read the Authorization header, If it doesn't exist, use an empty string

    // Check whether the request contains a Bearer token
    if (!header.startsWith("Bearer ")) {
        req.principal = null;   // No token means the requester is anonymous
        return next();  // Continue to the next middleware or route
    }

    try {

        const token = header.slice(7);  // Extract the token after "Bearer "
        
        // Verify the token and convert its claims into a principal
        // Store the principal on the request for later middleware
        req.principal = principalFrom(
            await verifyAccessToken(token)
        );

        return next();  // Continue processing the request
    } catch (err) {

        // Log the reason for rejection, but never log the token itself
        req.log?.warn(
            { reason: err.code ?? err.name },
            "token rejected"
        );

        return unauthorized(res, "invalid_token");  // Return a 401 Unauthorized response for an invalid token
    }
}

// Export the middleware so app.js can use it
module.exports = { authenticate };