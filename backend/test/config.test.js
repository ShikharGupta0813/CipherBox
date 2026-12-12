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
    expect(config.clientOrigin).toBe("http://localhost:5173");
    expect(config.maxFileBytes).toBe(10 * 1024 * 1024);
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
