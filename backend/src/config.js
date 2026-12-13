const path = require("path");

// Reads settings from environment variables (or a backend/.env file).
// The server refuses to start without strong secrets, so it can never run
// with a weak default by mistake.
function loadConfig(env = process.env) {
  const errors = [];

  const jwtSecret = env.JWT_SECRET || "";
  if (jwtSecret.length < 32) {
    errors.push("JWT_SECRET must be set and at least 32 characters long.");
  }

  const masterKey = env.MASTER_KEY || "";
  if (!/^[0-9a-fA-F]{64}$/.test(masterKey)) {
    errors.push("MASTER_KEY must be set to 64 hex characters (32 random bytes).");
  }

  if (errors.length) {
    const hint =
      'Generate values with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"';
    throw new Error(`Invalid configuration:\n- ${errors.join("\n- ")}\n${hint}`);
  }

  return {
    port: Number(env.PORT) || 3000,
    // MONGODB_URI is the name the MongoDB Atlas integration on Vercel uses.
    mongoUri: env.MONGO_URI || env.MONGODB_URI || "mongodb://127.0.0.1:27017/CipherBox",
    jwtSecret,
    jwtExpiresIn: env.JWT_EXPIRES_IN || "2h",
    masterKey,
    // One or more frontend addresses allowed to call the API, comma separated.
    clientOrigin: (env.CLIENT_ORIGIN || "http://localhost:5173")
      .split(",")
      .map((o) => o.trim().replace(/\/$/, ""))
      .filter(Boolean),
    // "blob" = private Vercel Blob store (chosen automatically when a Blob store
    // is connected: new stores give BLOB_STORE_ID and sign in with Vercel's
    // short-lived OIDC token, older ones give BLOB_READ_WRITE_TOKEN),
    // otherwise encrypted files are saved on local disk.
    storage:
      env.STORAGE === "disk"
        ? "disk"
        : env.STORAGE === "blob" || env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID
          ? "blob"
          : "disk",
    // Behind a hosting proxy (like Vercel) the real visitor IP is in X-Forwarded-For.
    trustProxy: env.TRUST_PROXY === "true" || Boolean(env.VERCEL),
    storageDir: path.resolve(env.STORAGE_DIR || path.join(__dirname, "..", "encrypted_files")),
    maxFileBytes: (Number(env.MAX_FILE_MB) || 10) * 1024 * 1024,
    rateLimit: env.DISABLE_RATE_LIMIT !== "true",
  };
}

module.exports = { loadConfig };
