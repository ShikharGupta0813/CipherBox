const crypto = require("crypto");

// Envelope encryption with AES-256-GCM, using Node's built-in crypto module.
//
// 1. Every file or message gets its own random 256-bit "data key".
// 2. The content is encrypted with that data key (AES-256-GCM).
// 3. The data key itself is encrypted ("wrapped") with the server's MASTER_KEY.
//
// So the database and the disk only ever hold encrypted content and wrapped keys.
// Someone who steals the database or the files cannot read anything without the
// MASTER_KEY, which lives only in the server's environment.
//
// GCM also adds an authentication tag, so any change to the stored bytes is
// detected on decrypt instead of silently returning garbage.

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12; // recommended IV size for GCM
const TAG_BYTES = 16;
const KEY_BYTES = 32;

function createVault(masterKeyHex) {
  const masterKey = Buffer.from(masterKeyHex, "hex");
  if (masterKey.length !== KEY_BYTES) {
    throw new Error("Master key must be 32 bytes (64 hex characters).");
  }

  function gcmEncrypt(key, plaintext, aad) {
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
    if (aad) cipher.setAAD(Buffer.from(aad, "utf8"));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return { iv, tag: cipher.getAuthTag(), ciphertext };
  }

  function gcmDecrypt(key, { iv, tag, ciphertext }, aad) {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    if (aad) decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  }

  function wrapKey(dataKey) {
    const { iv, tag, ciphertext } = gcmEncrypt(masterKey, dataKey, "cipherbox:data-key");
    return Buffer.concat([iv, tag, ciphertext]).toString("base64");
  }

  function unwrapKey(wrapped) {
    const raw = Buffer.from(wrapped, "base64");
    const iv = raw.subarray(0, IV_BYTES);
    const tag = raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
    const ciphertext = raw.subarray(IV_BYTES + TAG_BYTES);
    return gcmDecrypt(masterKey, { iv, tag, ciphertext }, "cipherbox:data-key");
  }

  // aad ("additional authenticated data") ties the ciphertext to one record,
  // e.g. "file:<id>". Copying ciphertext onto another record then fails to decrypt.
  function seal(plaintext, aad) {
    const dataKey = crypto.randomBytes(KEY_BYTES);
    const { iv, tag, ciphertext } = gcmEncrypt(dataKey, Buffer.from(plaintext), aad);
    return {
      ciphertext,
      iv: iv.toString("hex"),
      tag: tag.toString("hex"),
      wrappedKey: wrapKey(dataKey),
    };
  }

  function open({ ciphertext, iv, tag, wrappedKey }, aad) {
    const dataKey = unwrapKey(wrappedKey);
    return gcmDecrypt(
      dataKey,
      { iv: Buffer.from(iv, "hex"), tag: Buffer.from(tag, "hex"), ciphertext },
      aad
    );
  }

  return { seal, open, algorithm: ALGORITHM };
}

module.exports = { createVault };
