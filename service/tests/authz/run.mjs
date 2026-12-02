import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

import {
  startJwksServer,
  stopJwksServer,
  tokenFor,
  testConfig
} from "../helpers/tokens.mjs";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({
  path: path.resolve(currentDir, "../../.env")
});

// Use local test authentication settings instead of Auth0.
process.env.OIDC_ISSUER = testConfig.issuer;
process.env.OIDC_JWKS_URI = testConfig.jwksUri;
process.env.OIDC_AUDIENCE = testConfig.audience;

const STUDENT_A = "test|student-a";
const STUDENT_B = "test|student-b";
const UNREGISTERED = "test|unregistered-user";

const RESERVATION_A = "res_8Fk2p";
const ROOM_ID = "room_B77";

const studentScopes = [
  "reservations:read",
  "reservations:write",
  "rooms:read"
];

let app;
let db;
let server;
let baseUrl;

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function runTest(name, testFunction) {
  try {
    await testFunction();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (error) {
    failed++;
    console.error(`FAIL: ${name}`);
    console.error(`  ${error.message}`);
  }
}

async function request(url, token, options = {}) {
  const headers = {
    ...(options.headers || {})
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return fetch(`${baseUrl}${url}`, {
    ...options,
    headers
  });
}

async function main() {
  try {
    await startJwksServer();
    console.log("Local JWKS server started.");

    const api = await import("../../src/app.js");
    app = api.default ?? api;
    db = app.db;

    server = app.listen(0, "127.0.0.1");

    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });

    baseUrl = `http://127.0.0.1:${server.address().port}`;

    console.log(`Test API started at ${baseUrl}`);

    // Generate tokens for each test identity.
    const studentAToken = await tokenFor(STUDENT_A, studentScopes);
    const studentBToken = await tokenFor(STUDENT_B, studentScopes);
    const unregisteredToken = await tokenFor(
      UNREGISTERED,
      studentScopes
    );

    // Administrator token is not needed for these negative tests.

    // Confirm the seeded reservation belongs to Student A.
    await runTest(
      "Setup: Student A can read their own reservation",
      async () => {
        const response = await request(
          `/v1/reservations/${RESERVATION_A}`,
          studentAToken
        );

        assert(
          response.status === 200,
          `Expected 200, received ${response.status}`
        );

        const body = await response.json();

        assert(
          body.id === RESERVATION_A,
          "The returned reservation ID did not match."
        );
      }
    );

    // Test 1: Student B must not read Student A's reservation.
    await runTest(
      "Student B cannot read Student A's reservation",
      async () => {
        const response = await request(
          `/v1/reservations/${RESERVATION_A}`,
          studentBToken
        );

        assert(
          response.status === 404,
          `Expected 404, received ${response.status}`
        );
      }
    );
    // Test 1b: A nonexistent reservation and another student's
    // reservation must return identical responses.
    await runTest(
        "Nonexistent and unauthorized reservations return identical responses",
        async () => {
            const unauthorizedResponse = await request(
                `/v1/reservations/${RESERVATION_A}`,
                studentBToken
            );

            const nonexistentResponse = await request(
                "/v1/reservations/res_ZZZZZ",
                studentBToken
            );

            const unauthorizedBody = await unauthorizedResponse.text();
            const nonexistentBody = await nonexistentResponse.text();

            assert(
                unauthorizedResponse.status === 404,
                `Unauthorized reservation returned ${unauthorizedResponse.status}, expected 404`
            );

            assert(
                nonexistentResponse.status === 404,
                `Nonexistent reservation returned ${nonexistentResponse.status}, expected 404`
            );

            assert(
                unauthorizedBody === nonexistentBody,
                "The responses differ, potentially revealing whether the reservation exists."
            );
        }
    );

    // Test 2: Student B's collection must exclude Student A's reservation.
    await runTest(
      "Student B cannot see Student A's reservation in the collection",
      async () => {
        const response = await request(
          "/v1/reservations",
          studentBToken
        );

        assert(
          response.status === 200,
          `Expected 200, received ${response.status}`
        );

        const body = await response.json();

        assert(
          !body.items.some((item) => item.id === RESERVATION_A),
          "Student A's reservation appeared in Student B's collection."
        );
      }
    );

    // Test 3: An unregistered account must not read Student A's reservation.
    await runTest(
      "Unregistered user cannot read Student A's reservation",
      async () => {
        const response = await request(
          `/v1/reservations/${RESERVATION_A}`,
          unregisteredToken
        );

        assert(
          response.status === 404,
          `Expected 404, received ${response.status}`
        );
      }
    );

    // Test 4: A student must not update a room's status.
    // Also verify that the room's status remains unchanged.
    await runTest(
      "Student cannot update room status",
      async () => {
        const beforeResponse = await request(
          `/v1/rooms/${ROOM_ID}`,
          studentAToken
        );

        assert(
          beforeResponse.status === 200,
          `Could not read room before test: ${beforeResponse.status}`
        );

        const before = await beforeResponse.json();

        const updateResponse = await request(
          `/v1/rooms/${ROOM_ID}/status`,
          studentAToken,
          {
            method: "PUT",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              status: "maintenance"
            })
          }
        );

        assert(
          updateResponse.status === 403,
          `Expected 403, received ${updateResponse.status}`
        );

        const afterResponse = await request(
          `/v1/rooms/${ROOM_ID}`,
          studentAToken
        );

        assert(
          afterResponse.status === 200,
          `Could not read room after test: ${afterResponse.status}`
        );

        const after = await afterResponse.json();

        assert(
          after.roomStatus === before.roomStatus,
          "Room status changed despite the rejected request."
        );
      }
    );

    // Test 5: A request without a token must be rejected.
    await runTest(
      "Request without Authorization header returns 401",
      async () => {
        const response = await request(
          `/v1/reservations/${RESERVATION_A}`,
          null
        );

        assert(
          response.status === 401,
          `Expected 401, received ${response.status}`
        );
      }
    );

    // Test 6: Alter the payload without resigning the token.
    // Its original signature should no longer be valid.
    await runTest(
      "Tampered JWT returns 401",
      async () => {
        const parts = studentAToken.split(".");

        assert(
          parts.length === 3,
          "Generated JWT did not contain three parts."
        );

        const payload = JSON.parse(
          Buffer.from(parts[1], "base64url").toString("utf8")
        );

        payload.sub = STUDENT_B;

        const tamperedPayload = Buffer
          .from(JSON.stringify(payload))
          .toString("base64url");

        const tamperedToken = [
          parts[0],
          tamperedPayload,
          parts[2]
        ].join(".");

        const response = await request(
          `/v1/reservations/${RESERVATION_A}`,
          tamperedToken
        );

        assert(
          response.status === 401,
          `Expected 401, received ${response.status}`
        );
      }
    );

  } finally {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    }

    if (db) {
      await db.end();
    }

    await stopJwksServer();
  }

  console.log("\nAuthorization test results:");
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("Authorization test setup failed:", error);
  process.exitCode = 1;
});
