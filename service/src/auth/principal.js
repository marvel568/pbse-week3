// claims → principal (subject, kind, scopes)
// Responsibility: Translates provider-specific claims into a
// fixed internal shape.
// Why it is separate: Changing authorisation server
// touches only this file.

// Convert verified Auth0 token claims into a standardized
// principal object that the rest of the API can use
function principalFrom(claims) {
    return {
        subject: claims.sub,    // The subject identifies who made the request and Auth0 provides this through the "sub" claim
        
        // Determine whether the caller is a service or a user
        // "azp" identifies the authorized party (client application)
        // This comparison follows the assignment's proposed approach
        kind: claims.gty === "client-credentials" ? "service" : "user",

        // Extract the permissions granted to this access token
        // The "scope" claim is a space-separated string
        // split(" ") converts it into an array
        // filter(Boolean) removes empty entries
        scopes: String(claims.scope ?? "").split(" ").filter(Boolean),

        // Store the token ID, if provided
        // This can help identify individual tokens
        tokenId: claims.jti,
    };
}

// Export the function so other authentication files can use it
module.exports = { principalFrom };