const required = [
  "DB_HOST",
  "DB_PORT",
  "DB_NAME",
  "DB_USER",
  "DB_PASSWORD",
  "OIDC_ISSUER",  // Task 4
  "OIDC_JWKS_URI",
  "OIDC_AUDIENCE"
];

for (const name of required) {
  const value = process.env[name];

  if (value === undefined || (name !== "DB_PASSWORD" && !value.trim())) {
    console.error(`Config, Missing required environment variable: ${name}`);
    process.exit(1);
  }
}

module.exports = {
  port: Number(process.env.PORT || 8080),
  db: {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  },

  oidc: { // Task 4
    issuer: process.env.OIDC_ISSUER,
    jwksUri: process.env.OIDC_JWKS_URI,
    audience: process.env.OIDC_AUDIENCE,
  },
};
