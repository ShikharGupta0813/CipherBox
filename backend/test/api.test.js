const { describe, test, before, after } = require("node:test");
const { expect } = require("expect");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const mongoose = require("mongoose");
const request = require("supertest");
const { io: ioClient } = require("socket.io-client");
const { pathToFileURL } = require("url");
const { loadConfig } = require("../src/config");
const { createServer } = require("../src/createServer");
const Message = require("../src/models/Message");

// Uses MONGO_URI_TEST if you set it (a throwaway database!), otherwise starts
// an in-memory MongoDB with mongodb-memory-server.
let mongod;
let server;
let baseUrl;
let storageDir;
let e2e; // the real browser crypto module (frontend/src/e2e.js), run in Node

// Low PBKDF2 cost only to keep tests fast. The app itself uses 600,000.
const TEST_ITERATIONS = 1000;

const API = "/CipherBox";

before(async () => {
  e2e = await import(pathToFileURL(path.join(__dirname, "../../frontend/src/e2e.js")).href);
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

// Signs up and logs in exactly like the browser does: the password is turned
// into an auth key + wrap key, and a key pair is made. The password itself is
// never sent.
async function signupBody(username, password = "correct-horse-battery") {
  const creds = await e2e.deriveCredentials(username, password, TEST_ITERATIONS);
  const bundle = await e2e.createKeyBundle(creds.wrapKey);
  return {
    body: {
      name: username.toUpperCase(),
      username,
      email: `${username}@example.com`,
      authKey: creds.authKey,
      publicKey: bundle.publicKey,
      encryptedPrivateKey: bundle.encryptedPrivateKey,
      kdfIterations: TEST_ITERATIONS,
    },
    creds,
  };
}

async function createUser(username, password = "correct-horse-battery") {
  const { body } = await signupBody(username, password);
  await api().post(`${API}/signup`).send(body).expect(201);

  // Log in on a "new device": derive the keys again from the password only.
  const creds = await e2e.deriveCredentials(username, password, TEST_ITERATIONS);
  const res = await api().post(`${API}/login`).send({ username, authKey: creds.authKey }).expect(200);
  const privateKey = await e2e.unlockPrivateKey(creds.wrapKey, res.body.keys.encryptedPrivateKey);
  return { token: res.body.token, id: res.body.user.id, username, publicKey: res.body.user.publicKey, privateKey };
}

// Encrypt for the receiver and for the sender, like the chat page does.
function seal(from, to, content) {
  return e2e.encryptMessage(content, [
    { id: to.id, publicKey: to.publicKey },
    { id: from.id, publicKey: from.publicKey },
  ]);
}

async function sendText(from, to, content, expected = 201) {
  return api()
    .post(`${API}/messages/${to.id}`)
    .set(auth(from))
    .send({ kind: "text", envelope: await seal(from, to, content) })
    .expect(expected);
}

const auth = (user) => ({ Authorization: `Bearer ${user.token}` });

describe("accounts", () => {
  test("rejects bad signup input", async () => {
    const { body } = await signupBody("valid_name");
    const bad = (patch) => api().post(`${API}/signup`).send({ ...body, ...patch }).expect(400);
    await bad({ username: "a" });
    await bad({ email: "nope" });
    await bad({ authKey: "short" });
    await bad({ publicKey: "bm90IGEga2V5" }); // "not a key"
    await bad({ encryptedPrivateKey: { ciphertext: "abc", iv: "abc" } });
    await bad({ kdfIterations: 10 });
  });

  test("never receives or stores the real password", async () => {
    const password = "my-real-password-123";
    const { body } = await signupBody("nopass", password);
    expect(JSON.stringify(body)).not.toContain(password);
    await api().post(`${API}/signup`).send(body).expect(201);
    // Sending the plain password instead of the auth key does not work.
    await api().post(`${API}/login`).send({ username: "nopass", authKey: password }).expect(401);
    await api().post(`${API}/login`).send({ username: "nopass", password }).expect(401);
  });

  test("a wrong password cannot unlock the private key", async () => {
    await createUser("keyowner", "right-password-1");
    const right = await e2e.deriveCredentials("keyowner", "right-password-1", TEST_ITERATIONS);
    const res = await api().post(`${API}/login`).send({ username: "keyowner", authKey: right.authKey }).expect(200);
    const wrong = await e2e.deriveCredentials("keyowner", "wrong-password-1", TEST_ITERATIONS);
    await expect(e2e.unlockPrivateKey(wrong.wrapKey, res.body.keys.encryptedPrivateKey)).rejects.toThrow();
  });

  test("does not allow two users with the same username", async () => {
    await createUser("dupe");
    const { body } = await signupBody("DUPE", "another-password");
    const res = await api().post(`${API}/signup`).send(body).expect(409);
    expect(res.body.message).toMatch(/taken/);
  });

  test("gives the same error for a wrong username and a wrong password", async () => {
    await createUser("loginuser");
    const nobody = await e2e.deriveCredentials("nobody", "whatever-123", TEST_ITERATIONS);
    const wrong = await e2e.deriveCredentials("loginuser", "wrong-password", TEST_ITERATIONS);
    const a = await api().post(`${API}/login`).send({ username: "nobody", authKey: nobody.authKey }).expect(401);
    const b = await api().post(`${API}/login`).send({ username: "loginuser", authKey: wrong.authKey }).expect(401);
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

  test("lists other users with their public keys, not yourself", async () => {
    const u = await createUser("lister");
    await createUser("listed");
    const res = await api().get(`${API}/users?search=list`).set(auth(u)).expect(200);
    const names = res.body.users.map((x) => x.username);
    expect(names).toContain("listed");
    expect(names).not.toContain("lister");
    expect(res.body.users.find((x) => x.username === "listed").publicKey).toMatch(/^[A-Za-z0-9+/]+=*$/);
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

describe("end-to-end encrypted chat", () => {
  let carol;
  let dave;
  let mallory;

  before(async () => {
    carol = await createUser("carol");
    dave = await createUser("dave");
    mallory = await createUser("mallory");
  });

  test("the server stores only ciphertext and cannot read messages", async () => {
    await sendText(carol, dave, "hi dave, the OTP is 4321");
    await sendText(dave, carol, "thanks carol");

    // Look at everything the server keeps: no plain text anywhere.
    const raw = JSON.stringify(await Message.find({}).lean());
    expect(raw).not.toContain("OTP");
    expect(raw).not.toContain("thanks carol");

    const res = await api().get(`${API}/messages/${dave.id}`).set(auth(carol)).expect(200);
    expect(res.body.messages[0].content).toBeUndefined(); // the API has no plain text to give
    expect(JSON.stringify(res.body)).not.toContain("OTP");
  });

  test("the receiver and the sender can decrypt with their own private key", async () => {
    const res = await api().get(`${API}/messages/${carol.id}`).set(auth(dave)).expect(200);
    const forDave = await Promise.all(res.body.messages.map((m) => e2e.decryptMessage(m, dave.id, dave.privateKey)));
    expect(forDave).toEqual(["hi dave, the OTP is 4321", "thanks carol"]);

    const first = res.body.messages[0];
    expect(await e2e.decryptMessage(first, carol.id, carol.privateKey)).toBe("hi dave, the OTP is 4321");
  });

  test("nobody else can decrypt, not even with a stolen copy of the message", async () => {
    const res = await api().get(`${API}/messages/${carol.id}`).set(auth(dave)).expect(200);
    const msg = res.body.messages[0];
    // Mallory has no key entry for this message...
    await expect(e2e.decryptMessage(msg, mallory.id, mallory.privateKey)).rejects.toThrow();
    // ...and pretending to be Dave with Mallory's private key fails too.
    await expect(e2e.decryptMessage(msg, dave.id, mallory.privateKey)).rejects.toThrow();
    // And Mallory cannot load the chat between Carol and Dave.
    const theirs = await api().get(`${API}/messages/${carol.id}`).set(auth(mallory)).expect(200);
    expect(theirs.body.messages).toHaveLength(0);
  });

  test("a changed ciphertext is detected", async () => {
    const res = await api().get(`${API}/messages/${carol.id}`).set(auth(dave)).expect(200);
    const msg = { ...res.body.messages[0] };
    const bytes = e2e.fromBase64(msg.ciphertext);
    bytes[0] ^= 0xff;
    msg.ciphertext = e2e.toBase64(bytes);
    await expect(e2e.decryptMessage(msg, dave.id, dave.privateKey)).rejects.toThrow();
  });

  test("rejects envelopes that are not encrypted for exactly the sender and receiver", async () => {
    const send = (envelope, kind = "text") =>
      api().post(`${API}/messages/${dave.id}`).set(auth(carol)).send({ kind, envelope });

    // Encrypted for Mallory instead of Dave
    const wrongPeople = await e2e.encryptMessage("hello", [
      { id: mallory.id, publicKey: mallory.publicKey },
      { id: carol.id, publicKey: carol.publicKey },
    ]);
    await send(wrongPeople).expect(400);

    // Encrypted for three people
    const extra = await e2e.encryptMessage("hello", [
      { id: dave.id, publicKey: dave.publicKey },
      { id: carol.id, publicKey: carol.publicKey },
      { id: mallory.id, publicKey: mallory.publicKey },
    ]);
    await send(extra).expect(400);

    // Plain text instead of an envelope
    await api().post(`${API}/messages/${dave.id}`).set(auth(carol)).send({ content: "plain text" }).expect(400);

    // Bad one-time key, unknown type, too long, and messaging yourself
    const good = await seal(carol, dave, "hello");
    await send({ ...good, epk: "bm90IGEga2V5" }).expect(400);
    await send(good, "video").expect(400);
    await send({ ...good, ciphertext: "A".repeat(12_004) }).expect(413);
    await api()
      .post(`${API}/messages/${carol.id}`)
      .set(auth(carol))
      .send({ kind: "text", envelope: await seal(carol, carol, "me") })
      .expect(400);
  });

  test("clearing a chat hides it only for you", async () => {
    const erin = await createUser("erin");
    const frank = await createUser("frank");
    await sendText(erin, frank, "hello");
    await api().delete(`${API}/messages/${frank.id}`).set(auth(erin)).expect(200);

    const forErin = await api().get(`${API}/messages/${frank.id}`).set(auth(erin)).expect(200);
    const forFrank = await api().get(`${API}/messages/${erin.id}`).set(auth(frank)).expect(200);
    expect(forErin.body.messages).toHaveLength(0);
    expect(forFrank.body.messages).toHaveLength(1);
  });

  test("hides old server-encrypted messages from before end-to-end", async () => {
    const ivan = await createUser("ivan");
    const judy = await createUser("judy");
    await Message.collection.insertOne({ from: new mongoose.Types.ObjectId(ivan.id), to: new mongoose.Types.ObjectId(judy.id), kind: "text", createdAt: new Date() });
    const res = await api().get(`${API}/messages/${judy.id}`).set(auth(ivan)).expect(200);
    expect(res.body.messages).toHaveLength(0);
  });

  test("blocking stops messages both ways", async () => {
    const gina = await createUser("gina");
    const hank = await createUser("hank");
    await api().post(`${API}/users/${hank.id}/block`).set(auth(gina)).expect(200);
    await sendText(hank, gina, "hey", 403);
    await sendText(gina, hank, "hey", 403);
    await api().delete(`${API}/users/${hank.id}/block`).set(auth(gina)).expect(200);
    await sendText(hank, gina, "hey", 201);
  });

  test("socket refuses connections without a valid token", async () => {
    const socket = ioClient(baseUrl, { auth: { token: "bad" }, transports: ["websocket"], reconnection: false });
    const err = await new Promise((resolve) => socket.on("connect_error", resolve));
    expect(err.message).toMatch(/token/i);
    socket.close();
  });

  test("delivers encrypted messages live over the socket", async () => {
    const connect = (user) =>
      new Promise((resolve, reject) => {
        const s = ioClient(baseUrl, { auth: { token: user.token }, transports: ["websocket"], reconnection: false });
        s.on("connect", () => resolve(s));
        s.on("connect_error", reject);
      });
    const carolSocket = await connect(carol);
    const daveSocket = await connect(dave);

    const received = new Promise((resolve) => daveSocket.on("message:new", resolve));
    const envelope = await seal(carol, dave, "live hello");
    const ack = await new Promise((resolve) =>
      carolSocket.emit("message:send", { to: dave.id, kind: "text", envelope }, resolve)
    );
    expect(ack.ok).toBe(true);
    const msg = await received;
    expect(msg.from).toBe(carol.id);
    expect(JSON.stringify(msg)).not.toContain("live hello");
    expect(await e2e.decryptMessage(msg, dave.id, dave.privateKey)).toBe("live hello");

    carolSocket.close();
    daveSocket.close();
  });
});
