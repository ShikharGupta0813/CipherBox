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
    mongoUri: env.MONGO_URI || "mongodb://127.0.0.1:27017/CipherBox",
    jwtSecret,
    jwtExpiresIn: env.JWT_EXPIRES_IN || "2h",
    masterKey,
    clientOrigin: env.CLIENT_ORIGIN || "http://localhost:5173",
    storageDir: path.resolve(env.STORAGE_DIR || path.join(__dirname, "..", "encrypted_files")),
    maxFileBytes: (Number(env.MAX_FILE_MB) || 10) * 1024 * 1024,
    rateLimit: env.DISABLE_RATE_LIMIT !== "true",
  };
}

module.exports = { loadConfig };
