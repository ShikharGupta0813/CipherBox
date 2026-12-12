const express = require("express");
const { requireAuth } = require("../auth");
const { asyncHandler } = require("../http");

// REST side of the chat: load history, send (also possible over the socket),
// and clear a chat. Messages are end-to-end encrypted envelopes (see chat.js).
// New messages are pushed live to both people through `notify`.
function messageRoutes(config, { chat, notify }) {
  const router = express.Router();
  router.use(requireAuth(config));

  router.get(
    "/:userId",
    asyncHandler(async (req, res) => {
      const messages = await chat.history(req.user, req.params.userId, {
        before: req.query.before,
        limit: req.query.limit,
      });
      res.json({ messages });
    })
  );

  router.post(
    "/:userId",
    asyncHandler(async (req, res) => {
      const message = await chat.send(req.user, req.params.userId, req.body.kind || "text", req.body.envelope);
      notify(message);
      res.status(201).json({ message });
    })
  );

  router.delete(
    "/:userId",
    asyncHandler(async (req, res) => {
      await chat.clear(req.user, req.params.userId);
      res.json({ cleared: true });
    })
  );

  return router;
}

module.exports = { messageRoutes };
