# CipherBox

**Encrypted file sharing and real-time end-to-end encrypted chat.**

CipherBox is a full-stack web app where users can upload files, share them with other users, and chat in real time.

- **Chat is end-to-end encrypted.** A message is locked in the sender's browser and only the receiver's private key (and the sender's own) can open it. The server stores and forwards it but cannot read it.
- **Files are encrypted at rest** with **AES-256-GCM** before they touch the disk.

Built with **React, Node.js, Express, MongoDB and Socket.io**.

---

## Features

| Area | What you can do |
|---|---|
| **Accounts** | Sign up, log in, log out. The password never leaves the browser; the server gets a derived key and hashes it with bcrypt. Login uses JWT. |
| **Encrypted storage** | Upload a file. It is encrypted with its own random key before it touches the disk. |
| **Download** | The owner, and people the file is shared with, can download the original file. |
| **Encrypted view** | See the first bytes of a file exactly as stored on the server, to prove it is encrypted. |
| **Sharing** | Share a file with another user by username. Remove their access at any time. |
| **End-to-end chat** | Send text and small images live with Socket.io. Only the two people in the chat can read them. |
| **Safety code** | Each chat shows a short code made from the other person's public key. Compare it with them to make sure nobody swapped the key. |
| **Chat controls** | Block or unblock a user. Clear a chat on your side only. Unread dots for new messages. |

---

## How the chat encryption works (end-to-end)

Think of it like a padlock and its key. Everyone gets a **key pair**:

- a **public key** = an open padlock. Anyone can have it and use it to lock a box.
- a **private key** = the only key that opens that padlock. It stays with you.

To send Bob a message, Alice's browser locks it with Bob's padlock. Only Bob's private key can open it. The server only carries the locked box.

```mermaid
sequenceDiagram
    participant A as Alice's browser
    participant S as Server
    participant B as Bob's browser
    A->>S: get Bob's public key
    A->>A: encrypt message (AES-256-GCM, random key)
    A->>A: wrap that key for Bob and for Alice (ECDH P-256)
    A->>S: ciphertext + wrapped keys (no plain text)
    S->>B: forward the same ciphertext
    B->>B: unwrap the key with Bob's private key, decrypt
```

All of it uses the browser's built-in **Web Crypto API** (`frontend/src/e2e.js`). No home-made algorithms.

1. **Password to keys.** At signup and login the browser runs **PBKDF2-SHA256 (600,000 rounds)** on the password, then **HKDF** splits the result into two unrelated keys:
   - `authKey` is sent to the server to log in. The server stores only a bcrypt hash of it. **The real password is never sent.**
   - `wrapKey` never leaves the browser. It locks your private key.
2. **Your key pair.** At signup the browser makes an **ECDH P-256** key pair. The server stores the public key, and the private key **only locked with `wrapKey`**. So you can log in on any device, but the server cannot unlock your private key.
3. **Each message.** The browser makes a fresh random **AES-256-GCM** key and encrypts the message. Then it makes a one-time key pair, and for the receiver and for the sender it does ECDH + HKDF to wrap the message key. The server checks that the message is wrapped for exactly those two people, then stores and forwards it.
4. **Reading.** Your browser unwraps the message key with your private key and decrypts. GCM's authentication tag means any change to the stored data makes decryption fail.
5. **On this device.** After login the unlocked private key is kept in IndexedDB as a *non-extractable* key (scripts can use it but not copy it out). It is deleted when you log out.

### What is protected and what is not (honest list)

| | |
|---|---|
| ✅ Server can't read chats | The database holds only ciphertext and wrapped keys. A stolen database or a curious admin sees nothing readable. Tests check this. |
| ✅ Server never sees your password | Only a derived `authKey` is sent. |
| ✅ Tampering is detected | A changed message fails to decrypt and shows "Could not decrypt this message". |
| ⚠️ Forgot password = old chats lost | Your password is the only thing that unlocks your private key. There is no password reset; a reset would need a new key pair, and old messages would stay unreadable. |
| ⚠️ The server hands out public keys | A dishonest server could give you a fake public key. Compare the **safety code** with your friend (in person or on a call). The app also warns you if someone's key changes. |
| ⚠️ Metadata is visible | The server still knows **who** talked to **whom**, **when**, and roughly **how big** each message was. |
| ⚠️ No sender signatures | Messages are not signed, so the app trusts the server about who sent a message. |
| ⚠️ The web app itself | If someone changes the JavaScript the server sends (for example a hacked server), they could steal keys. This is a limit of every browser-based E2E app. |
| ⚠️ Old accounts and messages | Accounts made before end-to-end encryption have no key pair and must sign up again. Old server-encrypted messages are hidden. In development, the easiest way is to drop the database. |

## How the file encryption works (at rest)

Files use **envelope encryption**, the same pattern cloud key-management services use.

```mermaid
flowchart LR
    U[User uploads file] --> K[Random 256-bit data key]
    K --> E[AES-256-GCM encrypt file]
    E --> D[(Encrypted file on disk)]
    K --> W[Encrypt data key with MASTER_KEY]
    W --> M[(MongoDB: wrapped key + IV + auth tag)]
```

1. Each file gets its **own random key**.
2. The file is encrypted with that key using **AES-256-GCM** (Node's built-in `crypto` module).
3. That key is itself encrypted ("wrapped") with the server's `MASTER_KEY`, which lives only in an environment variable.
4. GCM adds an **authentication tag**, so if anyone changes the stored bytes, decryption fails instead of returning garbage.
5. Each ciphertext is bound to its own record id, so encrypted data cannot be copied onto another record.

**What this protects against:** a stolen database backup, a stolen disk, or a leaked storage bucket. Without the `MASTER_KEY` the files are useless.

**What it does not do:** files are *not* end-to-end encrypted. The server holds the master key, so the server itself can decrypt files. This keeps sharing simple (share by username, remove access at any time). End-to-end files are listed under Next steps.

---

## Other security measures

- No secrets in code. The server **refuses to start** without a strong `JWT_SECRET` and a valid `MASTER_KEY`.
- Rate limiting on login and signup to slow down password guessing.
- Same error for "wrong username" and "wrong password", with equal timing, so usernames cannot be guessed.
- Uploaded files are saved under random names, so a file name like `../../x` cannot escape the storage folder.
- Downloads are always sent as attachments, never rendered in the browser.
- Users only ever see "not found" for files they cannot access.
- `helmet` security headers, CORS limited to the frontend's address, size limits on uploads and messages.
- The Socket.io connection requires a valid JWT, and each user only receives their own messages.
- The server checks every encrypted chat message: a real P-256 one-time key, valid IVs, and exactly one wrapped key for the sender and one for the receiver.

---

## Tech stack

- **Frontend:** React 18, Vite, React Router, Socket.io client, GSAP, react-toastify
- **Backend:** Node.js, Express, Mongoose, Socket.io, Multer, bcrypt, jsonwebtoken, helmet
- **Database:** MongoDB
- **Encryption:** AES-256-GCM envelope encryption (Node.js `crypto`)
- **Tests:** Node's built-in test runner, Supertest, mongodb-memory-server
- **CI:** GitHub Actions (backend tests, frontend lint and build)

---

## Run it locally

### What you need

- Node.js 20.19 or newer
- MongoDB running locally (or a MongoDB Atlas connection string)

### 1. Backend

```bash
git clone https://github.com/ShikharGupta0813/CipherBox.git
cd CipherBox/backend
npm install
cp .env.example .env
```

Make two secrets and paste them into `backend/.env` as `JWT_SECRET` and `MASTER_KEY`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Then start the server:

```bash
npm run dev
```

The API and chat run at `http://localhost:3000`.

> Keep `MASTER_KEY` safe and never change it after you upload files. If it is lost or changed, existing files and messages cannot be decrypted.

### 2. Frontend

```bash
cd ../frontend
npm install
npm run dev
```

Open `http://localhost:5173`. If the backend runs somewhere else, copy `frontend/.env.example` to `frontend/.env` and change `VITE_API_URL`.

### 3. Try it

1. Sign up two users, for example `alice` and `bob` (use a private window for the second one).
2. As `alice`, open **Documents**, upload a file and click **View encrypted** to see the stored bytes.
3. Share the file with `bob`. As `bob`, open **Documents**: it appears under **Shared with me**. Download it.
4. Open **Chat** in both windows and send messages. They arrive instantly.
5. Look in MongoDB (`db.messages.find()`): you will only see base64 ciphertext, never the message text.
6. In Alice's chat with Bob, note Bob's **safety code**. In Bob's window, his own code is shown under his name as **My safety code**. They should match.

> Upgrading from an older version? Old accounts have no chat keys. Drop the development database (or sign up new users).

### Run the tests

```bash
cd backend
npm test
```

The tests start a temporary in-memory MongoDB, so you do not need a database or secrets. They cover the file encryption, login, file sharing rules, blocking and the live socket. The chat tests use the **real browser crypto module** (`frontend/src/e2e.js`, run in Node) and check that the database holds no plain text, that the receiver and the sender can decrypt, and that a third user cannot.

---

## Deploy on Vercel

CipherBox runs on Vercel as **two projects from this one repo**:

| Vercel project | Root directory | What it is |
|---|---|---|
| API | `backend` | Express + Socket.io, run as a Vercel Function (entry: `backend/index.js`) |
| Web app | `frontend` | The React app, built with Vite (`frontend/vercel.json` sends every page to `index.html`) |

### What each part needs

| Need | Why | Where it lives |
|---|---|---|
| MongoDB | Users, file records, encrypted messages | MongoDB Atlas (free tier). Install the **MongoDB Atlas** integration from the Vercel Marketplace on the API project; it sets `MONGODB_URI`. |
| File storage | Vercel functions have no lasting disk | A **private Vercel Blob** store connected to the API project. It sets `BLOB_STORE_ID` (or `BLOB_READ_WRITE_TOKEN` on older stores), and the API then uses Blob automatically. |
| Secrets | Login tokens and file keys | `JWT_SECRET` and `MASTER_KEY` as environment variables on the API project. **Keep a safe copy of `MASTER_KEY`: without it, stored files can never be decrypted.** |

API project environment variables:

```
JWT_SECRET=<64 random hex characters>
MASTER_KEY=<64 random hex characters>
CLIENT_ORIGIN=https://<your-web-app>.vercel.app
MAX_FILE_MB=4
MONGODB_URI=<set by the MongoDB Atlas integration>
BLOB_STORE_ID=<set by the Blob store>
```

Web app project environment variable (used at build time):

```
VITE_API_URL=https://<your-api>.vercel.app
```

### Limits on Vercel (honest notes)

- **Upload size:** a Vercel Function accepts at most about 4.5 MB per request, so files are limited to 4 MB there.
- **Live chat across servers:** Vercel can run more than one copy of the API. A live message reaches you instantly when both people are on the same copy. If not, the chat page checks for new messages every 5 seconds, so it still arrives, just a few seconds later. A Socket.io Redis adapter would make it instant everywhere.
- **Connection length:** a WebSocket closes when the function reaches its maximum run time. The chat reconnects by itself and catches up.

---

## API overview

All routes start with `/CipherBox`. Routes marked 🔒 need `Authorization: Bearer <token>`.

| Method | Route | What it does |
|---|---|---|
| POST | `/signup` | Create an account: `{ name, username, email, authKey, publicKey, encryptedPrivateKey, kdfIterations }` |
| POST | `/login` | Log in with `{ username, authKey }`. Returns a JWT and your still-locked private key |
| GET 🔒 | `/me` | Current user and locked private key |
| GET 🔒 | `/users?search=` | Other users, with their public keys |
| POST / DELETE 🔒 | `/users/:id/block` | Block / unblock a user |
| POST 🔒 | `/files` | Upload and encrypt a file (`multipart/form-data`, field `file`) |
| GET 🔒 | `/files` | My files and files shared with me |
| GET 🔒 | `/files/:id/download` | Decrypt and download |
| GET 🔒 | `/files/:id/encrypted-preview` | First 256 encrypted bytes, as hex |
| POST 🔒 | `/files/:id/share` | Share with `{ "username": "bob" }` |
| DELETE 🔒 | `/files/:id/share/:userId` | Remove someone's access |
| DELETE 🔒 | `/files/:id` | Delete a file (owner only) |
| GET 🔒 | `/messages/:userId` | Encrypted chat history with a user |
| POST 🔒 | `/messages/:userId` | Send `{ kind, envelope }` (also possible over the socket) |
| DELETE 🔒 | `/messages/:userId` | Clear the chat on my side |

**Socket.io:** connect with `io(API_URL, { auth: { token } })`, send `message:send` with `{ to, kind, envelope }`, and listen for `message:new`. An envelope is `{ ciphertext, iv, epk, keys: [{ user, wrappedKey, iv }] }`, made by `encryptMessage` in `frontend/src/e2e.js`.

---

## Project structure

```
backend/
  index.js          entry point on Vercel
  src/
    start.js        starts MongoDB + HTTP server (local)
    createServer.js Express app, routes, error handling
    config.js       reads and checks environment variables
    vault.js        AES-256-GCM envelope encryption (files)
    keys.js         checks public keys and encrypted chat data
    storage.js      saves encrypted files on disk, or in private Vercel Blob
    chat.js         chat rules: store/forward encrypted messages, history, clear, block
    socket.js       Socket.io with JWT auth
    models/         User, File, Message
    routes/         auth, users, files, messages
  test/             API, socket, crypto and config tests
frontend/
  src/              React pages: landing, login, signup, documents, chat
    e2e.js          end-to-end crypto (Web Crypto API)
    keystore.js     keeps the unlocked private key in IndexedDB
```

---

## Next steps

- End-to-end encrypted files (wrap each file key for every person it is shared with)
- Sign messages so the sender can be proven, and a recovery key for forgotten passwords
- Store encrypted files in AWS S3 instead of local disk
- Keep the master key in a key-management service (AWS KMS) and support key rotation
- Group chats and shared folders
- Refresh tokens and email verification

---

## Contact

- Email: shikhargupta484@gmail.com
- GitHub: [ShikharGupta0813](https://github.com/ShikharGupta0813)
