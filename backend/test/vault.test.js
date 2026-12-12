const { describe, test, before, after } = require("node:test");
const { expect } = require("expect");
const crypto = require("crypto");
const { createVault } = require("../src/vault");

const masterKey = crypto.randomBytes(32).toString("hex");

describe("vault (AES-256-GCM envelope encryption)", () => {
  const vault = createVault(masterKey);

  test("encrypts and decrypts back to the same bytes", () => {
    const plain = Buffer.from("top secret salary slip");
    const sealed = vault.seal(plain, "file:1");
    expect(sealed.ciphertext.equals(plain)).toBe(false);
    expect(sealed.ciphertext.includes(Buffer.from("secret"))).toBe(false);
    expect(vault.open(sealed, "file:1").equals(plain)).toBe(true);
  });

  test("uses a fresh key and IV every time", () => {
    const a = vault.seal(Buffer.from("same text"), "x");
    const b = vault.seal(Buffer.from("same text"), "x");
    expect(a.iv).not.toBe(b.iv);
    expect(a.wrappedKey).not.toBe(b.wrappedKey);
    expect(a.ciphertext.equals(b.ciphertext)).toBe(false);
  });

  test("detects tampering with the stored bytes", () => {
    const sealed = vault.seal(Buffer.from("hello world"), "file:1");
    sealed.ciphertext[0] ^= 0xff;
    expect(() => vault.open(sealed, "file:1")).toThrow();
  });

  test("refuses ciphertext moved to another record", () => {
    const sealed = vault.seal(Buffer.from("hello"), "file:1");
    expect(() => vault.open(sealed, "file:2")).toThrow();
  });

  test("cannot decrypt with a different master key", () => {
    const sealed = vault.seal(Buffer.from("hello"), "file:1");
    const other = createVault(crypto.randomBytes(32).toString("hex"));
    expect(() => other.open(sealed, "file:1")).toThrow();
  });

  test("rejects a master key of the wrong length", () => {
    expect(() => createVault("abcd")).toThrow(/32 bytes/);
  });
});
