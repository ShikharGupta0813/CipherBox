const { describe, test, before, after } = require("node:test");
const { expect } = require("expect");
const { loadConfig } = require("../src/config");

const good = {
  JWT_SECRET: "a".repeat(32),
  MASTER_KEY: "b".repeat(64),
};

describe("loadConfig", () => {
  test("accepts strong secrets and fills defaults", () => {
    const config = loadConfig(good);
    expect(config.port).toBe(3000);
    expect(config.clientOrigin).toEqual(["http://localhost:5173"]);
    expect(config.maxFileBytes).toBe(10 * 1024 * 1024);
    expect(config.storage).toBe("disk");
    expect(config.trustProxy).toBe(false);
  });

  test("hosting settings: several origins, Atlas URI name, Blob storage, proxy", () => {
    const config = loadConfig({
      ...good,
      CLIENT_ORIGIN: "https://cipherbox.vercel.app/, http://localhost:5173",
      MONGODB_URI: "mongodb+srv://example.invalid/db",
      BLOB_READ_WRITE_TOKEN: "x",
      VERCEL: "1",
    });
    expect(config.clientOrigin).toEqual(["https://cipherbox.vercel.app", "http://localhost:5173"]);
    expect(config.mongoUri).toBe("mongodb+srv://example.invalid/db");
    expect(config.storage).toBe("blob");
    expect(config.trustProxy).toBe(true);
  });

  test("refuses to start without a JWT secret", () => {
    expect(() => loadConfig({ MASTER_KEY: good.MASTER_KEY })).toThrow(/JWT_SECRET/);
  });

  test("refuses a short JWT secret", () => {
    expect(() => loadConfig({ ...good, JWT_SECRET: "helloworld@123" })).toThrow(/JWT_SECRET/);
  });

  test("refuses a master key that is not 64 hex characters", () => {
    expect(() => loadConfig({ ...good, MASTER_KEY: "not-hex" })).toThrow(/MASTER_KEY/);
  });
});
