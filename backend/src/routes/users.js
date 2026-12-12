const express = require("express");
const User = require("../models/User");
const { requireAuth } = require("../auth");
const { HttpError, asyncHandler, parseObjectId } = require("../http");

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function userRoutes(config) {
  const router = express.Router();
  router.use(requireAuth(config));

  // Other users to chat with or share files with.
  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 30) : "";
      const filter = { _id: { $ne: req.user._id } };
      if (search) {
        const pattern = new RegExp(escapeRegex(search), "i");
        filter.$or = [{ username: pattern }, { name: pattern }];
      }
      const users = await User.find(filter).sort({ username: 1 }).limit(50);
      const blocked = new Set(req.user.blocked.map(String));
      res.json({
        users: users.map((u) => ({ ...u.toPublic(), blocked: blocked.has(u._id.toString()) })),
      });
    })
  );

  router.post(
    "/:id/block",
    asyncHandler(async (req, res) => {
      const id = parseObjectId(req.params.id, "user id");
      if (id.equals(req.user._id)) throw new HttpError(400, "You cannot block yourself");
      if (!(await User.exists({ _id: id }))) throw new HttpError(404, "User not found");
      await User.updateOne({ _id: req.user._id }, { $addToSet: { blocked: id } });
      res.json({ blocked: true });
    })
  );

  router.delete(
    "/:id/block",
    asyncHandler(async (req, res) => {
      const id = parseObjectId(req.params.id, "user id");
      await User.updateOne({ _id: req.user._id }, { $pull: { blocked: id } });
      res.json({ blocked: false });
    })
  );

  return router;
}

module.exports = { userRoutes };
