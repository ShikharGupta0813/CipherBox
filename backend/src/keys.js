const crypto = require("crypto");
const { HttpError } = require("./http");

// Checks of the end-to-end data the browser sends. The server cannot decrypt
// any of it, but it can still refuse data that is clearly malformed.

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

function isBase64(value, { min = 1, max }) {
  return typeof value === "string" && value.length >= min && value.length <= max && B64.test(value);
}

// A public key must be a real P-256 key in SPKI format, base64 encoded.
function checkPublicKey(value, what = "public key") {
  if (!isBase64(value, { max: 200 })) throw new HttpError(400, `Invalid ${what}`);
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(value, "base64"), format: "der", type: "spki" });
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails.namedCurve !== "prime256v1") throw new Error();
  } catch {
    throw new HttpError(400, `Invalid ${what}: must be an ECDH P-256 key`);
  }
  return value;
}

function checkIv(value) {
  // 12 bytes for AES-GCM = 16 base64 characters
  if (!isBase64(value, { min: 16, max: 16 })) throw new HttpError(400, "Invalid IV");
  return value;
}

function checkEncryptedPrivateKey(value) {
  if (!value || typeof value !== "object") throw new HttpError(400, "Encrypted private key is required");
  if (!isBase64(value.ciphertext, { min: 100, max: 400 })) throw new HttpError(400, "Invalid encrypted private key");
  return { ciphertext: value.ciphertext, iv: checkIv(value.iv) };
}

module.exports = { isBase64, checkPublicKey, checkIv, checkEncryptedPrivateKey };
