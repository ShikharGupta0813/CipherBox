const { describe, test } = require("node:test");
const { expect } = require("expect");
const { createBlobStorage } = require("../src/storage");

// A fake of the @vercel/blob functions, so the test needs no network.
function fakeBlobApi() {
  const store = new Map();
  const calls = [];
  return {
    store,
    calls,
    async put(pathname, body, options) {
      calls.push({ pathname, options });
      store.set(pathname, Buffer.from(body));
      return { pathname };
    },
    async get(pathname, options) {
      calls.push({ pathname, options });
      if (!store.has(pathname)) return null;
      return { statusCode: 200, stream: new Blob([store.get(pathname)]).stream() };
    },
    async del(pathname) {
      store.delete(pathname);
    },
  };
}

describe("Blob storage (used on Vercel)", () => {
  test("saves, reads and deletes private blobs under random names", async () => {
    const api = fakeBlobApi();
    const storage = createBlobStorage(api);
    const data = Buffer.from([1, 2, 3, 250]);

    const name = await storage.put(data);
    expect(name).toMatch(/^[a-f0-9]{32}\.enc$/);
    expect(api.calls[0].pathname).toBe(`files/${name}`);
    expect(api.calls[0].options.access).toBe("private");

    expect(Buffer.compare(await storage.get(name), data)).toBe(0);
    await storage.remove(name);
    await expect(storage.get(name)).rejects.toThrow(/not found/);
  });

  test("refuses names that could point somewhere else", async () => {
    const storage = createBlobStorage(fakeBlobApi());
    await expect(storage.get("../secret.enc")).rejects.toThrow(/Invalid storage name/);
  });
});
