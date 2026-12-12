// End-to-end encryption for CipherBox chat, built only on the Web Crypto API
// (the browser's built-in, audited crypto). No home-made algorithms.
//
// The idea in one line: every user has a key pair. The public key is shared,
// the private key never leaves the user's browser unencrypted. A message is
// locked so that only the receiver's (and the sender's) private key can open it.
//
// 1. Password -> keys (deriveCredentials)
//    PBKDF2-SHA256 turns the password into a master secret in the browser.
//    HKDF splits it into two unrelated keys:
//      - authKey: sent to the server to log in (the server never sees the password)
//      - wrapKey: stays in the browser and locks/unlocks the private key
//
// 2. Account keys (createKeyBundle / unlockPrivateKey)
//    An ECDH P-256 key pair. The server stores the public key, and the private
//    key only in encrypted form (AES-GCM with wrapKey). So the user can log in
//    on any device, but the server can never read the private key.
//
// 3. Each message (encryptMessage / decryptMessage)
//    - A fresh random AES-256-GCM key encrypts the message.
//    - A fresh one-time ("ephemeral") ECDH key pair is made.
//    - For the receiver and for the sender: ECDH(ephemeral private, their public)
//      -> HKDF -> a key that encrypts ("wraps") the message key.
//    The server stores only: ciphertext, IVs, the ephemeral public key, and the
//    two wrapped keys. It cannot open any of them.

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const KDF_ITERATIONS = 600000; // OWASP recommendation for PBKDF2-SHA256
const ECDH = { name: "ECDH", namedCurve: "P-256" };
const MSG_INFO = "cipherbox-message-key-v1";

// ---------- small helpers ----------

export function toBase64(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < view.length; i += chunk) {
    binary += String.fromCharCode(...view.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

async function hkdfKey(baseKey, info, usages) {
  return subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode(info) },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    usages
  );
}

// ---------- 1. password -> authKey + wrapKey ----------

export async function deriveCredentials(username, password, iterations = KDF_ITERATIONS) {
  const salt = enc.encode(`cipherbox:v1:${username.trim().toLowerCase()}`);
  const passwordKey = await subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const master = await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, passwordKey, 256);
  const masterKey = await subtle.importKey("raw", master, "HKDF", false, ["deriveBits", "deriveKey"]);

  const authBits = await subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("cipherbox-auth-v1") },
    masterKey,
    256
  );
  const wrapKey = await hkdfKey(masterKey, "cipherbox-wrap-v1", ["encrypt", "decrypt"]);
  return { authKey: toHex(authBits), wrapKey };
}

// ---------- 2. account key pair ----------

export async function createKeyBundle(wrapKey) {
  const pair = await subtle.generateKey(ECDH, true, ["deriveBits"]);
  const publicKey = toBase64(await subtle.exportKey("spki", pair.publicKey));
  const pkcs8 = await subtle.exportKey("pkcs8", pair.privateKey);
  const iv = randomBytes(12);
  const ciphertext = await subtle.encrypt({ name: "AES-GCM", iv }, wrapKey, pkcs8);
  // Re-import as non-extractable: scripts can use it but cannot copy it out.
  const privateKey = await subtle.importKey("pkcs8", pkcs8, ECDH, false, ["deriveBits"]);
  return {
    publicKey,
    encryptedPrivateKey: { ciphertext: toBase64(ciphertext), iv: toBase64(iv) },
    privateKey,
  };
}

// Throws if the password (wrapKey) is wrong.
export async function unlockPrivateKey(wrapKey, encryptedPrivateKey) {
  const pkcs8 = await subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(encryptedPrivateKey.iv) },
    wrapKey,
    fromBase64(encryptedPrivateKey.ciphertext)
  );
  return subtle.importKey("pkcs8", pkcs8, ECDH, false, ["deriveBits"]);
}

function importPublicKey(base64Spki) {
  return subtle.importKey("spki", fromBase64(base64Spki), ECDH, false, []);
}

async function sharedWrapKey(privateKey, publicKey, userId, usages) {
  const bits = await subtle.deriveBits({ name: "ECDH", public: publicKey }, privateKey, 256);
  const base = await subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  return hkdfKey(base, `${MSG_INFO}|${userId}`, usages);
}

// ---------- 3. messages ----------

// recipients: [{ id, publicKey }], normally the receiver and the sender.
export async function encryptMessage(content, recipients) {
  const contentKey = await subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = randomBytes(12);
  const ciphertext = await subtle.encrypt({ name: "AES-GCM", iv }, contentKey, enc.encode(content));
  const rawContentKey = await subtle.exportKey("raw", contentKey);

  const ephemeral = await subtle.generateKey(ECDH, true, ["deriveBits"]);
  const epk = toBase64(await subtle.exportKey("spki", ephemeral.publicKey));

  const keys = [];
  for (const r of recipients) {
    const kek = await sharedWrapKey(ephemeral.privateKey, await importPublicKey(r.publicKey), r.id, ["encrypt"]);
    const wrapIv = randomBytes(12);
    const wrapped = await subtle.encrypt({ name: "AES-GCM", iv: wrapIv }, kek, rawContentKey);
    keys.push({ user: r.id, wrappedKey: toBase64(wrapped), iv: toBase64(wrapIv) });
  }
  return { ciphertext: toBase64(ciphertext), iv: toBase64(iv), epk, keys };
}

// Throws if this user has no key for the message or the data was changed.
export async function decryptMessage(message, myId, myPrivateKey) {
  const entry = (message.keys || []).find((k) => k.user === myId);
  if (!entry) throw new Error("This message was not encrypted for you");
  const kek = await sharedWrapKey(myPrivateKey, await importPublicKey(message.epk), myId, ["decrypt"]);
  const rawContentKey = await subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(entry.iv) },
    kek,
    fromBase64(entry.wrappedKey)
  );
  const contentKey = await subtle.importKey("raw", rawContentKey, "AES-GCM", false, ["decrypt"]);
  const plain = await subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(message.iv) },
    contentKey,
    fromBase64(message.ciphertext)
  );
  return dec.decode(plain);
}

// A short code made from a public key. Two people can compare it (in person or
// on a call) to check that the server did not swap in a fake key.
export async function fingerprint(base64Spki) {
  const hash = toHex(await subtle.digest("SHA-256", fromBase64(base64Spki)));
  return hash.slice(0, 32).match(/.{4}/g).join(" ");
}
