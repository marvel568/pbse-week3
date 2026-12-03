# Service — RoomReservation API

Implementation of the contract in `../openapi.yaml`.

Deployment URL: https://pbse-week3-vercel.vercel.app 
Example endpoint: https://pbse-week3-vercel.vercel.app/v1/rooms

## Operations (A.3)

| Operation | Served by | Remaining work |
|---|---|---|
| `GET /v1/rooms/{roomId}` | service | — |
| `GET /v1/rooms` | service | — |
| `POST /v1/reservations` | service | — |
| `GET /v1/reservations/{reservationId}` | service | — |
| `GET /v1/reservations` | service | — |
| `PUT /v1/rooms/{roomId}/status` | service | Updates room status and deletes reservations when unavailable. |

## Task 4 Scopes 

| Scope | Permits | Student | Admin |
|---|---|---|---|
| `rooms:read` | Browse rooms and their status | yes | yes |
| `rooms:manage` | Change a room's operational status | — | yes |
| `reservations:read` | Read reservations visible to the caller | yes | yes |
| `reservations:write` | Create a reservation for yourself | yes | — |
| `reservations:manage` | Oversee every student's reservations | — | yes |

"yes" means that actor may request the scope. Which reservations a caller may
actually see is decided by the object check (Step 8), not by the scope alone.

| Operation | Required scope |
|---|---|
| `GET /v1/rooms` | `rooms:read` |
| `GET /v1/rooms/{roomId}` | `rooms:read` |
| `PUT /v1/rooms/{roomId}/status` | `rooms:manage` |
| `GET /v1/reservations` | `reservations:read` |
| `GET /v1/reservations/{reservationId}` | `reservations:read` |
| `POST /v1/reservations` | `reservations:write` |
| `GET /health` | none (public) |

## Task 4 Step 8a Ownership Documentation
| Operation | Object named | Ownership rule |
|---|---|---|
| `GET /v1/rooms` | collection | No ownership restriction. Authenticated students and administrators with rooms:read can view rooms. |
| `GET /v1/rooms/{roomId}` | room | No ownership restriction. Authenticated students and administrators with rooms:read can view any room. |
| `PUT /v1/rooms/{roomId}/status` | room | Only administrators with rooms:manage can update room availability. |
| `GET /v1/reservations` | collection | Students can view only reservations associated with their own student ID. Administrators can view all reservations. The collection query must enforce this restriction in SQL. |
| `GET /v1/reservations/{reservationId}` | reservation | The reservation's student owner or an administrator with reservations:read can view it. Other students receive the same 404 response as for a nonexistent reservation. |
| `POST /v1/reservations` | reservation | Students with reservations:write can create reservations only under their own registered student ID. The student ID is resolved from the authenticated Auth0 subject, not supplied by the client. |

## Task 5 A.1 – User Workflows

The Room Reservation web application supports four primary workflows for students and administrators.

| Workflow | Screen | Permitted Role | API Operation |
|---|---|---|---|
| Browse Available Rooms | Available Rooms | Student | `GET /rooms` |
| Browse Available Rooms | Room Details | Student | `GET /rooms/{roomId}` |
| Make a Reservation | Reservation Form | Student | `POST /reservations` |
| Make a Reservation | Reservation Confirmation | Student | Uses the creation response; optionally `GET /reservations/{reservationId}` |
| View My Reservations | My Reservations | Student | `GET /reservations` |
| View My Reservations | Reservation Details | Student | `GET /reservations/{reservationId}` |
| Manage Room Status | Room Management | Administrator | `GET /rooms` |
| Manage Room Status | Room Details | Administrator | `GET /rooms/{roomId}` |
| Manage Room Status | Update Room Status | Administrator | `PUT /rooms/{roomId}/status` |

The application uses Auth0 authentication and role-based permissions. Students can browse rooms, create reservations, and view their own reservations. Administrators can inspect rooms and update their operational status.

## Failure catalogue (A.6.2)

Every row below is produced by `sendProblem()` in `src/problem.js`, and every
`status`/`type` pair here is also declared on the relevant operation in
`openapi.yaml`.

| Cause (in handler) | Status | Type URI |
|---|---|---|
| `roomId` path parameter doesn't match the id pattern | 400 | `https://api.example.com/problems/malformed-request` |
| `status`/`limit`/`cursor` query parameter invalid | 400 | `https://api.example.com/problems/malformed-request` |
| `Idempotency-Key` header missing or not a UUID | 400 | `https://api.example.com/problems/malformed-request` |
| Reservation body missing/mistyped fields | 400 | `https://api.example.com/problems/malformed-request` |
| Malformed JSON request body | 400 | `https://api.example.com/problems/malformed-request` |
| `reservationId` path parameter doesn't match the id pattern | 400 | `https://api.example.com/problems/malformed-request` |
| Room identifier not found (`GET /rooms/{roomId}`) | 404 | `https://api.example.com/problems/not-found` |
| Reservation identifier not found (`GET /reservations/{reservationId}`) | 404 | `https://api.example.com/problems/not-found` |
| `endTime` not after `startTime` | 422 | `https://api.example.com/problems/validation-failed` |
| `roomId` well-formed but doesn't reference an existing room (create) | 422 | `https://api.example.com/problems/validation-failed` |
| Room exists but `room_status` is not `available` | 409 | `https://api.example.com/problems/outlet-closed` |
| Overlapping active/confirmed reservation on the room | 409 | `https://api.example.com/problems/reservation-conflict` |
| Idempotency key reused with a different request body | 409 | `https://api.example.com/problems/idempotency-key-reuse` |
| Uncaught exception anywhere in the app | 500 | `https://api.example.com/problems/internal-error` |

## Running locally

\```
cp .env.example .env    # then fill in real DB credentials
npm install
mysql < db/schema.sql
mysql < db/seed.sql
npm start
\```

## Continuous integration (A.9)

The GitHub Actions workflow in `../.github/workflows/contract-tests.yml` runs
on every push and pull request. It starts MySQL, applies the committed schema
and seed data, and runs the contract and authorization test suites.

The contract tests verify API behaviour and idempotency. The authorization
tests use locally generated JWTs and a local JWKS server, so CI does not
depend on Auth0 or external token services.

## Restart-persistence check (A.7.1)

\```
# 1. create a few reservations via curl
# 2. stop the process (Ctrl+C)
# 3. start it again: npm start
# 4. GET the same reservations - they must still be there
\```
