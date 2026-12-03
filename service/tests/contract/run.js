const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

// Load the existing database configuration.
require("dotenv").config({
  path: path.resolve(__dirname, "../../.env")
});

let startJwksServer;
let stopJwksServer;
let tokenFor;
let testConfig;

let BASE_URL;
let API;

let studentToken;
let adminToken;

async function request(path, options = {}) {
  const url = path.startsWith("/v1/") ? path.replace(/^\/v1/, "") : path;

  const {
    authToken = studentToken,
    ...fetchOptions
  } = options;

  const response = await fetch(`${API}${url}`, {
    ...fetchOptions,
    headers: {
      Accept: "application/json, application/problem+json",
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...(fetchOptions.headers || {})
    }
  });

  let body = null;
  const text = await response.text();

  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  return { response, body };
}

function assertProblem(result, expectedStatus) {
  assert.equal(
    result.response.status,
    expectedStatus,
    `Expected HTTP ${expectedStatus}, got ${result.response.status}`
  );

  assert.match(
    result.response.headers.get("content-type") || "",
    /application\/problem\+json/i,
    "Error responses must use application/problem+json"
  );

  assert.equal(typeof result.body, "object");
  assert.equal(result.body.status, expectedStatus);
  assert.equal(typeof result.body.type, "string");
  assert.equal(typeof result.body.title, "string");
}

async function testListRooms() {
  const result = await request("/rooms");

  assert.equal(result.response.status, 200);
  assert.match(
    result.response.headers.get("content-type") || "",
    /application\/json/i
  );

  assert.equal(typeof result.body, "object");
  assert.ok(Array.isArray(result.body.items));

  for (const room of result.body.items) {
    assert.equal(typeof room.id, "string");
    assert.equal(typeof room.roomNumber, "string");
    assert.equal(typeof room.capacity, "number");
    assert.equal(typeof room.location, "string");
    assert.ok(["available", "reserved", "maintenance"].includes(room.room_status));
  }

  console.log("✓ GET /v1/rooms");
}

async function testListRoomsWithLimit() {
  const result = await request("/rooms?limit=1");

  assert.equal(result.response.status, 200);
  assert.ok(Array.isArray(result.body.items));
  assert.ok(result.body.items.length <= 1);

  console.log("✓ GET /v1/rooms?limit=1");
}

function reservationBody(overrides = {}) {
  return {
    roomId: "room_B77",
    studentId: "s7654321",
    startTime: "2026-11-01T10:00:00+07:00",
    endTime: "2026-11-01T12:00:00+07:00",
    ...overrides
  };
}

async function createReservation(key, body = reservationBody()) {
  return request("/reservations", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": key
    },
    body: JSON.stringify(body)
  });
}

async function testRoomCursorPagination() {
  const firstPage = await request("/rooms?limit=1");

  assert.equal(firstPage.response.status, 200);
  assert.equal(firstPage.body.items.length, 1);
  assert.equal(typeof firstPage.body.nextCursor, "string");

  const secondPage = await request(
    `/rooms?limit=1&cursor=${encodeURIComponent(firstPage.body.nextCursor)}`
  );

  assert.equal(secondPage.response.status, 200);
  assert.equal(secondPage.body.items.length, 1);
  assert.notEqual(secondPage.body.items[0].id, firstPage.body.items[0].id);

  console.log("GET /v1/rooms cursor pagination");
}

async function testInvalidCursor() {
  const result = await request("/rooms?cursor=not-a-cursor");

  assertProblem(result, 400);

  console.log("GET /v1/rooms invalid cursor -> 400");
}

async function testInvalidLimit() {
  const result = await request("/rooms?limit=0");

  assertProblem(result, 400);

  console.log("✓ GET /v1/rooms?limit=0 → 400");
}

async function testRoomNotFound() {
  //const result = await request("/rooms/room_DOES_NOT_EXIST");
  const result = await request("/rooms/room_9999999notreal");

  assertProblem(result, 404);

  console.log("✓ GET /v1/rooms/{roomId} → 404");
}

async function testInvalidRoomId() {
  const result = await request("/rooms/not-a-valid-room-id");

  assertProblem(result, 400);

  console.log("✓ GET /v1/rooms/{roomId} invalid ID → 400");
}

async function testRoomStatusFilters() {
  const maintenance = await request("/rooms?status=maintenance");
  const reserved = await request("/rooms?status=reserved");

  assert.equal(maintenance.response.status, 200);
  assert.deepEqual(maintenance.body.items.map((room) => room.id), ["room_A12"]);
  assert.equal(maintenance.body.items[0].room_status, "maintenance");
  assert.equal(reserved.response.status, 200);
  assert.deepEqual(reserved.body.items.map((room) => room.id), ["room_X91"]);
  assert.equal(reserved.body.items[0].room_status, "reserved");

  console.log("GET /v1/rooms status filters");
}

async function testMalformedJson() {
  const result = await request("/reservations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{"
  });

  assertProblem(result, 400);

  console.log("POST /v1/reservations malformed JSON -> 400");
}

async function testListReservations() {
  // Request the reservation collection and verify the documented array response.
  const result = await request("/reservations");

  assert.equal(result.response.status, 200);
  assert.ok(Array.isArray(result.body.items));

  for (const reservation of result.body.items) {
    // Check that every returned item contains the public reservation fields.
    assert.equal(typeof reservation.id, "string");
    assert.equal(typeof reservation.roomId, "string");
    assert.equal(typeof reservation.studentId, "string");
    assert.equal(typeof reservation.status, "string");
  }

  console.log("GET /v1/reservations");
}

async function testReservationRequiresIdempotencyKey() {
  const result = await request("/reservations", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      roomId: "room_7Kq",
      studentId: "s1234567",
      startTime: "2026-09-10T10:00:00+07:00",
      endTime: "2026-09-10T12:00:00+07:00"
    })
  });

  assertProblem(result, 400);

  console.log("✓ POST /v1/reservations without Idempotency-Key → 400");
}

async function testReservationValidation() {
  const invalidTimestamp = await createReservation(
    "00000000-0000-4000-8000-000000000001",
    reservationBody({ startTime: "2026-02-30T10:00:00+07:00" })
  );
  assertProblem(invalidTimestamp, 400);

  const invalidTimeRange = await createReservation(
    "00000000-0000-4000-8000-000000000002",
    reservationBody({ endTime: "2026-11-01T09:00:00+07:00" })
  );
  assertProblem(invalidTimeRange, 422);

  const unknownRoom = await createReservation(
    "00000000-0000-4000-8000-000000000003",
    reservationBody({ roomId: "room_Z99" })
  );
  assertProblem(unknownRoom, 422);

  console.log("POST /v1/reservations validation -> 400 and 422");
}

async function testReservationConflicts() {
  const unavailableRoom = await createReservation(
    "00000000-0000-4000-8000-000000000004",
    reservationBody({ roomId: "room_A12" })
  );
  assertProblem(unavailableRoom, 409);

  const overlappingReservation = await createReservation(
    "00000000-0000-4000-8000-000000000005",
    reservationBody({
      roomId: "room_7Kq",
      startTime: "2026-09-10T10:30:00+07:00",
      endTime: "2026-09-10T11:30:00+07:00"
    })
  );
  assertProblem(overlappingReservation, 409);

  console.log("POST /v1/reservations domain conflicts -> 409");
}

async function testCreateReadAndIdempotency() {
  // Use a new key on every suite run while reusing it within this test for replay.
  const key = crypto.randomUUID();
  const created = await createReservation(key);

  assert.equal(created.response.status, 201);
  assert.match(created.response.headers.get("location") || "", /^\/v1\/reservations\/res_/);
  assert.equal(created.body.status, "confirmed");
  assert.equal(typeof created.body.createdAt, "string");

  const read = await request(created.response.headers.get("location"));
  assert.equal(read.response.status, 200);
  assert.deepEqual(read.body, created.body);

  const replay = await createReservation(key);
  assert.equal(replay.response.status, 201);
  assert.equal(replay.response.headers.get("location"), created.response.headers.get("location"));
  assert.deepEqual(replay.body, created.body);

  const reusedKey = await createReservation(
    key,
    reservationBody({
      startTime: "2026-11-01T13:00:00+07:00",
      endTime: "2026-11-01T15:00:00+07:00"
    })
  );
  assertProblem(reusedKey, 409);

  if (process.env.PERSISTENCE_ID_FILE) {
    fs.writeFileSync(process.env.PERSISTENCE_ID_FILE, created.body.id, "utf8");
  }

  console.log("POST /v1/reservations create, read, and idempotency");
}

async function testUpdateRoomStatusDeletesReservations() {
  // Get the latest ETag before each room status update.
  async function updateRoomStatus(status) {
    const room = await request("/rooms/room_B77", {
      authToken: adminToken
    });

    assert.equal(room.response.status, 200);

    const etag = room.response.headers.get("ETag");

    assert.ok(etag, "Room GET response must include an ETag");

    return request("/rooms/room_B77/status", {
      authToken: adminToken,
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "If-Match": etag
      },
      body: JSON.stringify({ status })
    });
  }

  // Restore the reusable test room before creating a reservation for this test.
  const restore = await updateRoomStatus("available");
  assert.equal(restore.response.status, 200);

  // Create a separate reservation so this test can verify that the status update deletes it.
  const created = await createReservation(
    crypto.randomUUID(),
    reservationBody({
      startTime: "2026-12-01T10:00:00+07:00",
      endTime: "2026-12-01T12:00:00+07:00"
    })
  );
  assert.equal(created.response.status, 201);

  // Mark the reusable room unavailable through the status sub-resource.
  const update = await updateRoomStatus("maintenance");

  assert.equal(update.response.status, 200);
  assert.equal(update.body.room_status, "maintenance");

  // Read the created reservation to confirm the status update removed it.
  const reservation = await request(created.response.headers.get("location"));
  assertProblem(reservation, 404);

  // Return the reusable room to its seed status for subsequent local runs.
  const cleanup = await updateRoomStatus("available");
  assert.equal(cleanup.response.status, 200);

  console.log("PUT /v1/rooms/{roomId}/status deletes reservations");
}

async function main() {
  const helper = await import("../helpers/tokens.mjs");

  startJwksServer = helper.startJwksServer;
  stopJwksServer = helper.stopJwksServer;
  tokenFor = helper.tokenFor;
  testConfig = helper.testConfig;

  // Configure the API to trust the local test JWTs.
  process.env.OIDC_ISSUER = testConfig.issuer;
  process.env.OIDC_JWKS_URI = testConfig.jwksUri;
  process.env.OIDC_AUDIENCE = testConfig.audience;

  let app;
  let db;
  let server;

  try {
    // Start the local JWKS server.
    await startJwksServer();
    console.log("Local JWKS server started.");

    // Import the API only after configuring its environment.
    const api = await import("../../src/app.js");
    app = api.default ?? api;
    db = app.db;

    // Start the API on an available local port.
    server = app.listen(0, "127.0.0.1");

    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });

    const address = server.address();
    BASE_URL = `http://127.0.0.1:${address.port}`;
    API = `${BASE_URL}/v1`;

    console.log(`Test API started at ${BASE_URL}`);

    // Generate a Student A token.
    studentToken = await tokenFor(
      "test|student-a",
      ["reservations:read", "reservations:write", "rooms:read"]
    );

    // Generate an administrator token.
    adminToken = await tokenFor(
      "test|admin",
      [
        "reservations:read",
        "reservations:write",
        "reservations:manage",
        "rooms:read",
        "rooms:manage"
      ]
    );

    console.log("\nRunning contract tests...");

    await testListRooms();
    await testListRoomsWithLimit();
    await testRoomCursorPagination();
    await testInvalidLimit();
    await testInvalidCursor();
    await testRoomNotFound();
    await testInvalidRoomId();
    await testRoomStatusFilters();
    await testListReservations();
    await testMalformedJson();
    await testReservationRequiresIdempotencyKey();
    await testReservationValidation();
    await testReservationConflicts();
    await testUpdateRoomStatusDeletesReservations();
    await testCreateReadAndIdempotency();

    console.log("\nContract tests passed.");
  } finally {
    // Shut down the API.
    if (server?.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    }

    // Close the database connection pool.
    if (db) {
      await db.end();
    }

    // Shut down the local JWKS server.
    await stopJwksServer();
  }
}

main().catch((error) => {
  console.error("\nContract tests failed.");
  console.error(error);
  process.exit(1);
});
