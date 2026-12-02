import { createServer } from "node:http";
import { generateKeyPair, exportJWK, SignJWT } from "jose";

const TEST_ISSUER = "http://127.0.0.1:9000/";
const TEST_AUDIENCE = "https://studyroom-api";

const { publicKey, privateKey } = await generateKeyPair("RS256");

const jwk = {
  ...(await exportJWK(publicKey)),
  kid: "roomreservation-test-key",
  alg: "RS256",
  use: "sig"
};

export const jwksServer = createServer((_req, res) => {
  res.writeHead(200, {
    "Content-Type": "application/json"
  });

  res.end(JSON.stringify({
    keys: [jwk]
  }));
});

export const testConfig = {
  issuer: TEST_ISSUER,
  audience: TEST_AUDIENCE,
  jwksUri: "http://127.0.0.1:9000/.well-known/jwks.json"
};

export async function startJwksServer() {
  await new Promise((resolve, reject) => {
    jwksServer.once("error", reject);

    jwksServer.listen(9000, "127.0.0.1", resolve);
  });
}

export async function stopJwksServer() {
  if (jwksServer.listening) {
    await new Promise((resolve, reject) => {
      jwksServer.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
}

export async function tokenFor(subject, scopes = []) {
  return new SignJWT({
    scope: scopes.join(" ")
  })
    .setProtectedHeader({
      alg: "RS256",
      kid: jwk.kid
    })
    .setIssuer(TEST_ISSUER)
    .setAudience(TEST_AUDIENCE)
    .setSubject(subject)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
}
