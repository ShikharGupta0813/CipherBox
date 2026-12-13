const http = require("http");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const multer = require("multer");
const { createVault } = require("./vault");
const { createStorage } = require("./storage");
const { createChatService } = require("./chat");
const { attachSocket } = require("./socket");
const { authRoutes } = require("./routes/auth");
const { userRoutes } = require("./routes/users");
const { fileRoutes } = require("./routes/files");
const { messageRoutes } = require("./routes/messages");
const { HttpError } = require("./http");

// Builds the Express app and the Socket.io server, without connecting to
// MongoDB or listening on a port. That makes it easy to test.
function createServer(config) {
  const vault = createVault(config.masterKey);
  const storage = createStorage(config);
  const chat = createChatService();

  const app = express();
  if (config.trustProxy) app.set("trust proxy", 1); // so rate limits see the real visitor IP
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: config.clientOrigin, credentials: true }));
  // An encrypted image message is at most ~700 KB, so 1 MB is enough.
  app.use(express.json({ limit: "1mb" }));

  const httpServer = http.createServer(app);
  const { io, notify } = attachSocket(httpServer, config, { chat });

  app.get("/CipherBox/health", (req, res) => res.json({ ok: true }));
  app.use("/CipherBox", authRoutes(config));
  app.use("/CipherBox/users", userRoutes(config));
  app.use("/CipherBox/files", fileRoutes(config, { vault, storage }));
  app.use("/CipherBox/messages", messageRoutes(config, { chat, notify }));

  app.use((req, res) => res.status(404).json({ message: "Not found" }));

  // One place that turns errors into clean JSON answers.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ message: err.message });
    if (err instanceof multer.MulterError) {
      const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      const message =
        err.code === "LIMIT_FILE_SIZE"
          ? `File is too large (max ${Math.round(config.maxFileBytes / 1024 / 1024)} MB)`
          : err.message;
      return res.status(status).json({ message });
    }
    if (err.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid JSON body" });
    if (err.type === "entity.too.large") return res.status(413).json({ message: "Request body is too large" });
    if (err.name === "ValidationError") return res.status(400).json({ message: err.message });
    console.error(err);
    return res.status(500).json({ message: "Internal server error" });
  });

  return { app, httpServer, io };
}

module.exports = { createServer };
