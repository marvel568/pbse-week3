// verify signature, exp, iss, aud → claims
// Responsibility: Cryptography and standard claims.
// Why it is separate: The only place that knows about JWKS; can be
// replaced wholesale in tests.

// Import the application's configuration.
// This contains the Auth0 issuer, JWKS URL, and API audience.
const config = require("../config");

// These variables will store the jose functions and JWKS instance
// They are initialized once and reused for subsequent requests
let jwks;
let jwtVerify;

// Load jose and initialize the JWKS connection if they haven't
// already been initialized
async function loadJose() {
    if (!jwks || !jwtVerify) {

        const jose = await import("jose");  // jose uses ES modules, so we load it dynamically to remain compatible with this project's CommonJS structure
        jwtVerify = jose.jwtVerify; // Extract the JWT verification function from jose.
        
        // Create a remote JSON Web Key Set using Auth0's public keys
        // Auth0 uses these keys to sign its access tokens
        // The JWKS library automatically fetches and caches the keys, so we don't need to download them for every API request
        jwks = jose.createRemoteJWKSet(
            new URL(config.oidc.jwksUri)
        );
    }
}

// Verify an incoming Auth0 access token
// The function returns the token's claims if verification succeeds
// If verification fails, jose throws an error
async function verifyAccessToken(raw) {
    await loadJose();   // Make sure jose and the JWKS instance are initialized

    // Verify the token using Auth0's public signing keys
    const { payload } = await jwtVerify(raw, jwks, {
        issuer: config.oidc.issuer, // Confirm that the token was issued by our Auth0 tenant
        audience: config.oidc.audience, // Confirm that the token was issued for our StudyRoom API
        algorithms: ["RS256"],  // Only accept RS256 signatures to prevent tokens using unexpected signing algorithms
        clockTolerance: 5,  // Allow a five-second difference between system clocks when checking time-based claims such as expiration
        }
    );

    return payload; // Return the verified token claims to be used later to identify the API caller
}

// Export the function so other authentication files (such as authenticate.js) can use it
module.exports = { verifyAccessToken };