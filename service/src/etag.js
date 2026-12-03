const crypto = require("crypto");

// Generate an ETag for a JSON representation.
function createETag(body) {
  const json = JSON.stringify(body);

  return `"${crypto
    .createHash("sha256")
    .update(json)
    .digest("base64url")}"`;
}

// Check whether the client's If-Match header matches the current ETag.
// If-Match uses strong comparison, so weak ETags do not match.
function matchesIfMatch(ifMatch, etag) {
  if (!ifMatch) return false;

  return ifMatch.split(",").some(value => {
    const candidate = value.trim();

    return candidate === "*" || candidate === etag;
  });
}

// Send a JSON response with an ETag.
// If the client already has the same representation, return 304.
function sendConditionalJson(req, res, body) {
  const etag = createETag(body);

  res.set("ETag", etag);
  res.set("Cache-Control", "private, no-cache");

  const ifNoneMatch = req.get("If-None-Match");

  if (ifNoneMatch) {
    const matches = ifNoneMatch.split(",").some(value => {
      const candidate = value.trim();

      return (
        candidate === "*" ||
        candidate === etag ||
        candidate === `W/${etag}`
      );
    });

    if (matches) {
      return res.status(304).end();
    }
  }

  return res.status(200).json(body);
}

module.exports = {
  createETag,
  matchesIfMatch,
  sendConditionalJson
};
