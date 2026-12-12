const express = require("express");
const bcrypt = require("bcrypt");
const { rateLimit } = require("express-rate-limit");
const User = require("../models/User");
const { signToken, requireAuth } = require("../auth");
const { HttpError, asyncHandler } = require("../http");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Compared against when the username does not exist, so a wrong username and a
// wrong password take about the same time (makes guessing usernames harder).
const DUMMY_HASH = bcrypt.hashSync("cipherbox-dummy-password", 10);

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
      const password = typeof req.body.password === "string" ? req.body.password : "";

      if (!name) throw new HttpError(400, "Name is required");
      if (!/^[a-z0-9_.]{3,30}$/.test(username)) {
        throw new HttpError(400, "Username must be 3-30 characters: letters, numbers, _ or .");
      }
      if (!EMAIL_PATTERN.test(email)) throw new HttpError(400, "Please enter a valid email");
      if (password.length < 8 || password.length > 72) {
        throw new HttpError(400, "Password must be 8 to 72 characters long");
      }
      if (await User.exists({ username })) throw new HttpError(409, "Username is already taken");

      const hash = await bcrypt.hash(password, 12);
      try {
        await User.create({ name, username, email, password: hash });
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
      const password = typeof req.body.password === "string" ? req.body.password : "";

      const user = await User.findOne({ username }).select("+password");
      const ok = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);
      if (!user || !ok) throw new HttpError(401, "Invalid username or password");

      res.json({ token: signToken(user, config), user: user.toPublic() });
    })
  );

  router.get(
    "/me",
    requireAuth(config),
    asyncHandler(async (req, res) => {
      res.json({ user: req.user.toPublic(), blocked: req.user.blocked.map(String) });
    })
  );

  return router;
}

module.exports = { authRoutes };
