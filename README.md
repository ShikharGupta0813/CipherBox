# CipherBox

**Encrypted file sharing and real-time encrypted chat.**

CipherBox is a full-stack web app where users can upload files, share them with other users, and chat in real time. Every file and every chat message is encrypted with **AES-256-GCM** before it is saved, so the database and the disk only ever hold unreadable data.

Built with **React, Node.js, Express, MongoDB and Socket.io**.

---

## Features

| Area | What you can do |
|---|---|
| **Accounts** | Sign up, log in, log out. Passwords are hashed with bcrypt. Login uses JWT. |
| **Encrypted storage** | Upload a file. It is encrypted with its own random key before it touches the disk. |
| **Download** | The owner, and people the file is shared with, can download the original file. |
| **Encrypted view** | See the first bytes of a file exactly as stored on the server, to prove it is encrypted. |
| **Sharing** | Share a file with another user by username. Remove their access at any time. |
| **Real-time chat** | Send text and small images live with Socket.io. Messages are stored encrypted. |
| **Chat controls** | Block or unblock a user. Clear a chat on your side only. Unread dots for new messages. |

---

## How the encryption works

CipherBox uses **envelope encryption**, the same pattern cloud key-management services use.

```mermaid
flowchart LR
    U[User uploads file] --> K[Random 256-bit data key]
    K --> E[AES-256-GCM encrypt file]
    E --> D[(Encrypted file on disk)]
    K --> W[Encrypt data key with MASTER_KEY]
    W --> M[(MongoDB: wrapped key + IV + auth tag)]
```

1. Each file and each chat message gets its **own random key**.
2. The content is encrypted with that key using **AES-256-GCM** (Node's built-in `crypto` module, no home-made crypto).
3. That key is itself encrypted ("wrapped") with the server's `MASTER_KEY`, which lives only in an environment variable.
4. GCM adds an **authentication tag**, so if anyone changes the stored bytes, decryption fails instead of returning garbage.
5. Each ciphertext is bound to its own record id, so encrypted data cannot be copied onto another record.

**What this protects against:** a stolen database backup, a stolen disk, or a leaked storage bucket. Without the `MASTER_KEY` the data is useless.

**What it does not do (honest note):** this is *encryption at rest*, not end-to-end encryption. The server holds the master key, so the server itself can decrypt. True end-to-end encryption (keys only on users' devices) is listed under Next steps.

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

### Run the tests

```bash
cd backend
npm test
```

The tests start a temporary in-memory MongoDB, so you do not need a database or secrets. They cover the encryption, login, file sharing rules, chat, blocking and the live socket.

---

## API overview

All routes start with `/CipherBox`. Routes marked 🔒 need `Authorization: Bearer <token>`.

| Method | Route | What it does |
|---|---|---|
| POST | `/signup` | Create an account |
| POST | `/login` | Log in, returns a JWT |
| GET 🔒 | `/me` | Current user |
| GET 🔒 | `/users?search=` | Other users |
| POST / DELETE 🔒 | `/users/:id/block` | Block / unblock a user |
| POST 🔒 | `/files` | Upload and encrypt a file (`multipart/form-data`, field `file`) |
| GET 🔒 | `/files` | My files and files shared with me |
| GET 🔒 | `/files/:id/download` | Decrypt and download |
| GET 🔒 | `/files/:id/encrypted-preview` | First 256 encrypted bytes, as hex |
| POST 🔒 | `/files/:id/share` | Share with `{ "username": "bob" }` |
| DELETE 🔒 | `/files/:id/share/:userId` | Remove someone's access |
| DELETE 🔒 | `/files/:id` | Delete a file (owner only) |
| GET 🔒 | `/messages/:userId` | Chat history with a user |
| POST 🔒 | `/messages/:userId` | Send a message (also possible over the socket) |
| DELETE 🔒 | `/messages/:userId` | Clear the chat on my side |

**Socket.io:** connect with `io(API_URL, { auth: { token } })`, send `message:send` with `{ to, kind, content }`, and listen for `message:new`.

---

## Project structure

```
backend/
  src/
    server.js       starts MongoDB + HTTP server
    app.js          Express app, routes, error handling
    config.js       reads and checks environment variables
    vault.js        AES-256-GCM envelope encryption
    storage.js      saves encrypted files on disk
    chat.js         chat rules (send, history, clear, block)
    socket.js       Socket.io with JWT auth
    models/         User, File, Message
    routes/         auth, users, files, messages
  test/             API, socket, crypto and config tests
frontend/
  src/              React pages: landing, login, signup, documents, chat
```

---

## Next steps

- End-to-end encryption with keys generated in the browser (Web Crypto API)
- Store encrypted files in AWS S3 instead of local disk
- Keep the master key in a key-management service (AWS KMS) and support key rotation
- Group chats and shared folders
- Refresh tokens and email verification

---

## Contact

- Email: shikhargupta484@gmail.com
- GitHub: [ShikharGupta0813](https://github.com/ShikharGupta0813)
