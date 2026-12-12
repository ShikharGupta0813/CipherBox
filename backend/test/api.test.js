const { describe, test, before, after } = require("node:test");
const { expect } = require("expect");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const mongoose = require("mongoose");
const request = require("supertest");
const { io: ioClient } = require("socket.io-client");
const { loadConfig } = require("../src/config");
const { createServer } = require("../src/app");
const Message = require("../src/models/Message");

// Uses MONGO_URI_TEST if you set it (a throwaway database!), otherwise starts
// an in-memory MongoDB with mongodb-memory-server.
let mongod;
let server;
let baseUrl;
let storageDir;

const API = "/CipherBox";

before(async () => {
  let uri = process.env.MONGO_URI_TEST;
  if (!uri) {
    const { MongoMemoryServer } = require("mongodb-memory-server");
    mongod = await MongoMemoryServer.create();
    uri = mongod.getUri("cipherbox-test");
  }
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();

  storageDir = await fs.mkdtemp(path.join(os.tmpdir(), "cipherbox-test-"));
  const config = loadConfig({
    JWT_SECRET: crypto.randomBytes(32).toString("hex"),
    MASTER_KEY: crypto.randomBytes(32).toString("hex"),
    STORAGE_DIR: storageDir,
    DISABLE_RATE_LIMIT: "true",
  });
  config.maxFileBytes = 64 * 1024; // small limit so the "too large" test is quick

  server = createServer(config);
  await new Promise((resolve) => server.httpServer.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.httpServer.address().port}`;
});

after(async () => {
  if (server) {
    server.io.close();
    await new Promise((resolve) => server.httpServer.close(resolve));
  }
  await mongoose.connection.dropDatabase().catch(() => {});
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
  if (storageDir) await fs.rm(storageDir, { recursive: true, force: true });
});

const api = () => request(server.httpServer);

async function createUser(username) {
  const password = "correct-horse-battery";
  await api()
    .post(`${API}/signup`)
    .send({ name: username.toUpperCase(), username, email: `${username}@example.com`, password })
    .expect(201);
  const res = await api().post(`${API}/login`).send({ username, password }).expect(200);
  return { token: res.body.token, id: res.body.user.id, username };
}

const auth = (user) => ({ Authorization: `Bearer ${user.token}` });

describe("accounts", () => {
  test("rejects bad signup input", async () => {
    await api().post(`${API}/signup`).send({ name: "A", username: "a", email: "a@b.co", password: "longenough" }).expect(400);
    await api().post(`${API}/signup`).send({ name: "A", username: "valid_name", email: "nope", password: "longenough" }).expect(400);
    await api().post(`${API}/signup`).send({ name: "A", username: "valid_name", email: "a@b.co", password: "short" }).expect(400);
  });

  test("does not allow two users with the same username", async () => {
    await createUser("dupe");
    const res = await api()
      .post(`${API}/signup`)
      .send({ name: "X", username: "DUPE", email: "x@example.com", password: "another-password" })
      .expect(409);
    expect(res.body.message).toMatch(/taken/);
  });

  test("gives the same error for a wrong username and a wrong password", async () => {
    await createUser("loginuser");
    const a = await api().post(`${API}/login`).send({ username: "nobody", password: "whatever-123" }).expect(401);
    const b = await api().post(`${API}/login`).send({ username: "loginuser", password: "wrong-password" }).expect(401);
    expect(a.body.message).toBe(b.body.message);
  });

  test("never returns the password hash", async () => {
    const u = await createUser("nohash");
    const me = await api().get(`${API}/me`).set(auth(u)).expect(200);
    expect(JSON.stringify(me.body)).not.toMatch(/password|\$2b\$/);
  });

  test("protects routes with a valid token", async () => {
    await api().get(`${API}/me`).expect(401);
    await api().get(`${API}/me`).set({ Authorization: "Bearer not-a-real-token" }).expect(401);
  });

  test("lists other users, not yourself", async () => {
    const u = await createUser("lister");
    await createUser("listed");
    const res = await api().get(`${API}/users?search=list`).set(auth(u)).expect(200);
    const names = res.body.users.map((x) => x.username);
    expect(names).toContain("listed");
    expect(names).not.toContain("lister");
  });
});

describe("encrypted files", () => {
  let alice;
  let bob;
  const secret = Buffer.from("Account number and salary details: very private");

  before(async () => {
    alice = await createUser("alice");
    bob = await createUser("bob");
  });

  async function uploadAs(user, name = "notes.txt", content = secret) {
    const res = await api().post(`${API}/files`).set(auth(user)).attach("file", content, name).expect(201);
    return res.body.file;
  }

  test("stores only encrypted bytes on disk and decrypts on download", async () => {
    const file = await uploadAs(alice);
    const blobs = await fs.readdir(storageDir);
    expect(blobs.length).toBeGreaterThan(0);
    for (const name of blobs) {
      const stored = await fs.readFile(path.join(storageDir, name));
      expect(stored.includes(Buffer.from("salary"))).toBe(false);
    }

    const res = await api()
      .get(`${API}/files/${file.id}/download`)
      .set(auth(alice))
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on("data", (c) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers["content-disposition"]).toMatch(/^attachment/);
    expect(Buffer.compare(res.body, secret)).toBe(0);
  });

  test("keeps non-English file names", async () => {
    const file = await uploadAs(alice, "रिपोर्ट résumé.txt");
    expect(file.name).toBe("रिपोर्ट résumé.txt");
  });

  test("shows an encrypted preview that is not the plain text", async () => {
    const file = await uploadAs(alice);
    const res = await api().get(`${API}/files/${file.id}/encrypted-preview`).set(auth(alice)).expect(200);
    expect(res.body.algorithm).toBe("aes-256-gcm");
    expect(res.body.previewHex).not.toContain(secret.toString("hex").slice(0, 20));
  });

  test("other users cannot see a file until it is shared, and lose access when unshared", async () => {
    const file = await uploadAs(alice);
    await api().get(`${API}/files/${file.id}/download`).set(auth(bob)).expect(404);

    const shared = await api().post(`${API}/files/${file.id}/share`).set(auth(alice)).send({ username: "bob" }).expect(200);
    expect(shared.body.file.sharedWith.map((u) => u.username)).toEqual(["bob"]);

    const list = await api().get(`${API}/files`).set(auth(bob)).expect(200);
    expect(list.body.shared.map((f) => f.id)).toContain(file.id);
    expect(list.body.shared[0].sharedWith).toBeUndefined(); // only the owner sees the share list
    await api().get(`${API}/files/${file.id}/download`).set(auth(bob)).expect(200);

    await api().delete(`${API}/files/${file.id}/share/${bob.id}`).set(auth(alice)).expect(200);
    await api().get(`${API}/files/${file.id}/download`).set(auth(bob)).expect(404);
  });

  test("only the owner can share or delete", async () => {
    const file = await uploadAs(alice);
    await api().post(`${API}/files/${file.id}/share`).set(auth(alice)).send({ username: "bob" }).expect(200);
    await api().post(`${API}/files/${file.id}/share`).set(auth(bob)).send({ username: "bob" }).expect(404);
    await api().delete(`${API}/files/${file.id}`).set(auth(bob)).expect(404);
  });

  test("delete removes the encrypted blob too", async () => {
    const before = (await fs.readdir(storageDir)).length;
    const file = await uploadAs(alice);
    expect((await fs.readdir(storageDir)).length).toBe(before + 1);
    await api().delete(`${API}/files/${file.id}`).set(auth(alice)).expect(200);
    expect((await fs.readdir(storageDir)).length).toBe(before);
    await api().get(`${API}/files/${file.id}/download`).set(auth(alice)).expect(404);
  });

  test("detects a tampered file", async () => {
    const before = new Set(await fs.readdir(storageDir));
    const file = await uploadAs(alice);
    const blob = (await fs.readdir(storageDir)).find((n) => !before.has(n));
    const p = path.join(storageDir, blob);
    const bytes = await fs.readFile(p);
    bytes[0] ^= 0xff;
    await fs.writeFile(p, bytes);
    await api().get(`${API}/files/${file.id}/download`).set(auth(alice)).expect(500);
  });

  test("rejects files over the size limit and bad ids", async () => {
    await api().post(`${API}/files`).set(auth(alice)).attach("file", Buffer.alloc(65 * 1024), "big.bin").expect(413);
    await api().post(`${API}/files`).set(auth(alice)).expect(400);
    await api().get(`${API}/files/not-an-id/download`).set(auth(alice)).expect(400);
  });
});

describe("encrypted chat", () => {
  let carol;
  let dave;

  before(async () => {
    carol = await createUser("carol");
    dave = await createUser("dave");
  });

  test("stores messages encrypted and returns them in order", async () => {
    await api().post(`${API}/messages/${dave.id}`).set(auth(carol)).send({ content: "hi dave, the OTP is 4321" }).expect(201);
    await api().post(`${API}/messages/${carol.id}`).set(auth(dave)).send({ content: "thanks carol" }).expect(201);

    const raw = await Message.find({}).lean();
    for (const m of raw) {
      expect(Buffer.from(m.ciphertext.buffer || m.ciphertext).includes(Buffer.from("OTP"))).toBe(false);
    }

    const res = await api().get(`${API}/messages/${dave.id}`).set(auth(carol)).expect(200);
    expect(res.body.messages.map((m) => m.content)).toEqual(["hi dave, the OTP is 4321", "thanks carol"]);
  });

  test("validates messages", async () => {
    await api().post(`${API}/messages/${dave.id}`).set(auth(carol)).send({ content: "   " }).expect(400);
    await api().post(`${API}/messages/${dave.id}`).set(auth(carol)).send({ content: "x".repeat(2001) }).expect(400);
    await api()
      .post(`${API}/messages/${dave.id}`)
      .set(auth(carol))
      .send({ kind: "image", content: "data:text/html;base64,PHNjcmlwdD4=" })
      .expect(400);
    await api().post(`${API}/messages/${carol.id}`).set(auth(carol)).send({ content: "me" }).expect(400);
  });

  test("clearing a chat hides it only for you", async () => {
    const erin = await createUser("erin");
    const frank = await createUser("frank");
    await api().post(`${API}/messages/${frank.id}`).set(auth(erin)).send({ content: "hello" }).expect(201);
    await api().delete(`${API}/messages/${frank.id}`).set(auth(erin)).expect(200);

    const forErin = await api().get(`${API}/messages/${frank.id}`).set(auth(erin)).expect(200);
    const forFrank = await api().get(`${API}/messages/${erin.id}`).set(auth(frank)).expect(200);
    expect(forErin.body.messages).toHaveLength(0);
    expect(forFrank.body.messages).toHaveLength(1);
  });

  test("blocking stops messages both ways", async () => {
    const gina = await createUser("gina");
    const hank = await createUser("hank");
    await api().post(`${API}/users/${hank.id}/block`).set(auth(gina)).expect(200);
    await api().post(`${API}/messages/${gina.id}`).set(auth(hank)).send({ content: "hey" }).expect(403);
    await api().post(`${API}/messages/${hank.id}`).set(auth(gina)).send({ content: "hey" }).expect(403);
    await api().delete(`${API}/users/${hank.id}/block`).set(auth(gina)).expect(200);
    await api().post(`${API}/messages/${gina.id}`).set(auth(hank)).send({ content: "hey" }).expect(201);
  });

  test("socket refuses connections without a valid token", async () => {
    const socket = ioClient(baseUrl, { auth: { token: "bad" }, transports: ["websocket"], reconnection: false });
    const err = await new Promise((resolve) => socket.on("connect_error", resolve));
    expect(err.message).toMatch(/token/i);
    socket.close();
  });

  test("delivers messages live over the socket", async () => {
    const connect = (user) =>
      new Promise((resolve, reject) => {
        const s = ioClient(baseUrl, { auth: { token: user.token }, transports: ["websocket"], reconnection: false });
        s.on("connect", () => resolve(s));
        s.on("connect_error", reject);
      });
    const carolSocket = await connect(carol);
    const daveSocket = await connect(dave);

    const received = new Promise((resolve) => daveSocket.on("message:new", resolve));
    const ack = await new Promise((resolve) =>
      carolSocket.emit("message:send", { to: dave.id, kind: "text", content: "live hello" }, resolve)
    );
    expect(ack.ok).toBe(true);
    const msg = await received;
    expect(msg.content).toBe("live hello");
    expect(msg.from).toBe(carol.id);

    carolSocket.close();
    daveSocket.close();
  });
});
