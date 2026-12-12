const express = require("express");
const bcrypt = require("bcrypt");
const { rateLimit } = require("express-rate-limit");
const User = require("../models/User");
const { signToken, requireAuth } = require("../auth");
const { HttpError, asyncHandler } = require("../http");
const { checkPublicKey, checkEncryptedPrivateKey } = require("../keys");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Compared against when the username does not exist, so a wrong username and a
// wrong password take about the same time (makes guessing usernames harder).
const DUMMY_HASH = bcrypt.hashSync("cipherbox-dummy-password", 10);
// The browser never sends the real password. It sends an "auth key" derived
// from the password (PBKDF2 + HKDF). A second key from the same password stays
// in the browser and unlocks the user's private chat key.
const AUTH_KEY_PATTERN = /^[0-9a-f]{64}$/;

function authKeyFrom(body) {
  const value = typeof body.authKey === "string" ? body.authKey : "";
  return AUTH_KEY_PATTERN.test(value) ? value : "";
}

function str(value) {
  return typeof value === "string" ? value.trim() : "";
}

function authRoutes(config) {
  const router = express.Router();

  // Slows down password guessing: at most 20 attempts per 15 minutes per IP.
  const limiter = config.rateLimit
    ? rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false })
    : (req, res, next) => next();

  router.post(
    "/signup",
    limiter,
    asyncHandler(async (req, res) => {
      const name = str(req.body.name);
      const username = str(req.body.username).toLowerCase();
      const email = str(req.body.email).toLowerCase();
      const authKey = authKeyFrom(req.body);
      const kdfIterations = Number(req.body.kdfIterations);

      if (!name) throw new HttpError(400, "Name is required");
      if (name.length > 60) throw new HttpError(400, "Name is too long");
      if (!/^[a-z0-9_.]{3,30}$/.test(username)) {
        throw new HttpError(400, "Username must be 3-30 characters: letters, numbers, _ or .");
      }
      if (!EMAIL_PATTERN.test(email) || email.length > 254) throw new HttpError(400, "Please enter a valid email");
      if (!authKey) throw new HttpError(400, "Missing or invalid auth key");
      if (!Number.isInteger(kdfIterations) || kdfIterations < 1000 || kdfIterations > 10_000_000) {
        throw new HttpError(400, "Invalid key settings");
      }
      const publicKey = checkPublicKey(req.body.publicKey);
      const encryptedPrivateKey = checkEncryptedPrivateKey(req.body.encryptedPrivateKey);
      if (await User.exists({ username })) throw new HttpError(409, "Username is already taken");

      const hash = await bcrypt.hash(authKey, 12);
      try {
        await User.create({ name, username, email, password: hash, publicKey, encryptedPrivateKey, kdfIterations });
      } catch (err) {
        if (err.code === 11000) throw new HttpError(409, "Username is already taken");
        throw err;
      }
      res.status(201).json({ message: `Hello ${name}, your account is ready. Please log in.` });
    })
  );

  router.post(
    "/login",
    limiter,
    asyncHandler(async (req, res) => {
      const username = str(req.body.username).toLowerCase();
      const authKey = authKeyFrom(req.body);

      const user = await User.findOne({ username }).select("+password");
      const ok = await bcrypt.compare(authKey, user ? user.password : DUMMY_HASH);
      if (!user || !ok || !authKey) throw new HttpError(401, "Invalid username or password");

      // keys = the private key, still encrypted. Only this user's browser can unlock it.
      res.json({ token: signToken(user, config), user: user.toPublic(), keys: user.keyBundle() });
    })
  );

  router.get(
    "/me",
    requireAuth(config),
    asyncHandler(async (req, res) => {
      res.json({ user: req.user.toPublic(), keys: req.user.keyBundle(), blocked: req.user.blocked.map(String) });
    })
  );

  return router;
}

module.exports = { authRoutes };
