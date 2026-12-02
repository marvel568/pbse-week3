# 0003 — Authentication and access control

## Context

Session 3 deliberately had no authentication. Session 4 adds authentication
and access control on top of the running RoomReservation service without
rewriting its existing contract implementation.

The service has two domain actors with different responsibilities. Students
make and inspect their own reservations. Administrators manage room
availability and need visibility of all reservations. The existing room-status
operation is especially consequential because making a room unavailable
deletes its reservation entries.

## Decision

### Authorization server

The production service will use Auth0, in the `roomreservation-pbse` tenant in
the Australia region, as its authorization server. Auth0 provides a publicly
reachable JWKS endpoint that the Vercel deployment can use to verify signed
access tokens. Refresh-token rotation is enabled with reuse detection and a
zero-second overlap period. Reuse of a rotated refresh token revokes its token
family; this behaviour will be evidenced during the worksheet's refresh-token
test step.

### How tests obtain tokens

Production tokens will not be required in CI. Authentication tests will create
short-lived JWTs locally using a dedicated test signing key and will configure
the service with the matching local JWKS fixture. The test key is separate from
the Auth0 production signing keys and is never used by the deployed service.

The test tokens contain the claims expected by the service: a subject (sub), an audience (aud), an issuer (iss), an expiry (exp), and authorization scopes or permissions.

The service extracts scopes from the scope and permissions claims. These claims are used to determine which operations the authenticated principal may perform.

### Domain actors and authorization rules

| Actor | What they do |
|---|---|
| Student | May call `GET /health` and read room information through `GET /v1/rooms` and `GET /v1/rooms/{roomId}`. May create reservations and read reservations. |
| Administrator | May read every reservation through `GET /v1/reservations`, read any individual reservation, and update room status through `PUT /v1/rooms/{roomId}/status`. |

The service will derive the acting identity and authorization scopes from a verified access token.
It will not trust a client-supplied role header or a `studentId` supplied
only in the request body. When creating a reservation, the authenticated
student identity will be used to enforce ownership.

The following scopes are used by the service:

| Actor | Scopes |
|---|---|
| Student | `reservations:read`, `reservations:write`, `rooms:read` |
| Administrator | `reservations:read`, `reservations:write`, `reservations:manage`, `rooms:read`, `rooms:manage` |

The `reservations:manage` scope grants administrator-level reservation visibility. The `rooms:manage` scope is required to update room status.

Reservation ownership is enforced separately by mapping the authenticated Auth0 subject to a student ID in the database.

### Client classification

Every application that requests a token is classified by one question: can
the user read values stored inside this application?

| Our client | Runs on | Public/Confidential | Flow | Holds a secret? |
|---|---|---|---|---|
| Web client (Session 5) | User's browser | Public | Authorization Code + PKCE | No |
| Mobile client (Session 6) | User's device | Public | Authorization Code + PKCE | No |

Rules for public clients:

1. Authorization Code with PKCE, no client secret.
2. The client sends only the hash of a random verifier (the challenge) and
   must present the original verifier at code exchange, so an intercepted
   code alone is useless.
3. `state` is random, stored until the callback, and compared. It protects
   the login-to-callback link, a different problem from the one PKCE solves.
4. Redirect URIs are registered and matched in full, with no wildcards.
5. Tokens never appear in the browser address bar.

Obfuscating or splitting a secret inside a public client does not make it
confidential: the app must reconstruct the value to use it, so a user who
controls the device can read it.

## Alternatives considered

### Cookie-based server sessions

Server-side sessions would require session storage, CSRF protection, and
cookie-specific deployment configuration. They are less suitable for this
JSON API and its independent clients, so bearer access tokens were selected.

### Self-hosted authorization server

The team could host its own token issuer and JWKS endpoint. That would add
security-sensitive infrastructure, key rotation, user management, and
operational work beyond the scope of the worksheet. Auth0 was selected instead.

### Retrieving Auth0 tokens during CI

CI could obtain tokens from Auth0 at test time, but each test run would depend
on an external network service and persistent test-user state. Local test JWTs
and a local JWKS fixture were selected to keep tests reproducible.

### Trusting a role supplied by the client

Accepting a header or request-body field such as `role: admin` would let any
caller grant itself administrative access. Roles must therefore come only from
a token that has passed signature, issuer, audience, and expiry validation.

## Consequences

The service will need authentication configuration for the expected issuer,
audience, JWKS location, and authorization claim format. Production
configuration will be provided as environment variables; secrets and private
keys will not be committed to the repository.

Protected endpoints will return `401 Unauthorized` when a token is missing,
expired, malformed, or cannot be verified. They will return `403 Forbidden`
when a verified caller lacks the required scope. A reservation that 
does not exist and a reservation that belongs to another student are both 
answered with an identical `404 Not Found`, so identifiers cannot be enumerated. 
These failures will be documented in OpenAPI as Problem Details responses 
and tested in CI.

Authentication middleware is enforced on the protected API routes. The service verifies access-token signatures, issuer, audience, expiry, and permitted signing algorithm before constructing an authenticated principal.
Route-level scope checks and reservation ownership checks enforce access control. Missing or invalid tokens return 401 Unauthorized; insufficient permissions return 403 Forbidden. Requests for reservations belonging to another student return 404 Not Found, preventing unauthorized users from discovering reservation identifiers.
These behaviours are covered by automated contract and authorization tests.

### Step 10 — Refresh Token Rotation and Reuse Detection

**Authorization Server:** Auth0

**Configuration:**
- Allow Refresh Token Rotation: Enabled
- Maximum Refresh Token Lifetime: 2592000 seconds (30 days)
- Rotation Overlap Period: 0 seconds
- Refresh Token grant: Enabled
- Allow Offline Access: Enabled

**10(a) — Token storage**

The browser frontend is outside the scope of this assignment and will be implemented in a subsequent session. Therefore, token storage has not yet been implemented.

The intended storage approach is:
- Access tokens will be kept in browser memory.
- Refresh tokens will be stored in an `HttpOnly`, `Secure`, `SameSite` cookie.
- Tokens will not be stored in `localStorage`.

Implementing the refresh-token cookie securely will require server-side handling because browser JavaScript cannot create an HttpOnly cookie.

**10(b) — Refresh Token Rotation Test**

The test was performed against Auth0 using the Authorization Code Flow with PKCE and the `/oauth/token` endpoint.

1. **Exchange RT1 for RT2**
   - RT2 received: `true`
   - RT1 and RT2 are different: `true`
   - Result: PASS

2. **Reuse RT1**
   - Auth0 rejected RT1: `true`
   - Auth0 response: `invalid_grant`
   - Result: PASS

3. **Attempt to use RT2 after RT1 reuse**
   - Auth0 rejected RT2: `true`
   - Auth0 response: `invalid_grant`
   - Result: PASS

**Conclusion:**

Auth0 successfully rotated the refresh token when RT1 was exchanged for RT2. When the previously used RT1 was presented again, Auth0 rejected it and revoked the associated refresh-token family. The subsequent attempt to use RT2 was also rejected, demonstrating refresh-token reuse detection.

### Step 11 — Negative Authorization Tests

**11(a) — Local test keys and JWKS**

A dedicated RSA key pair is generated for automated tests. A local JWKS HTTP server exposes the corresponding public key, allowing the API to verify test JWTs without contacting Auth0.

The test environment configures the API with the local test issuer, audience, and JWKS endpoint. Production Auth0 signing keys are not used by the test suite.

**11(b) — Authorization test results**

The following authorization tests were implemented:

| Test | Expected result | Result |
|---|---|---|
| Student A reads their own reservation | 200 | PASS |
| Student B reads Student A's reservation | 404 | PASS |
| Student B lists reservations and attempts to see Student A's reservation | Reservation excluded | PASS |
| Unregistered user reads Student A's reservation | 404 | PASS |
| Student attempts to update room status | 403 | PASS |
| Request without Authorization header | 401 | PASS |
| Tampered JWT | 401 | PASS |

The assignment's authorization scenarios were adapted to the RoomReservation
domain. Courier and outlet-specific scenarios are not applicable because
these actors and resources do not exist in this service. Their relevant
authorization boundaries are represented by student reservation ownership
and administrator-only room management.

**11(c) — RED/GREEN verification**

Authorization checks were temporarily disabled individually to verify that the corresponding tests detected the security failures.

The tests produced the expected failures when the following protections were disabled:

- Individual reservation ownership check.
- Reservation collection ownership filter.
- Administrator-only room-status permission check.
- Global authentication middleware.

After restoring the protections, the authorization suite passed all seven tests.
Note: When the global authentication middleware was disabled, five tests
failed because authenticated requests were rejected. The missing-token and
tampered-token tests still passed because the route-level scope middleware
also rejects requests without an authenticated principal.

**Conclusion:**

The authorization rules are enforced through automated tests. The tests demonstrate that users cannot access reservations belonging to other students or perform administrator-only operations without the required permissions.