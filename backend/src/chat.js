const mongoose = require("mongoose");
const Message = require("./models/Message");
const User = require("./models/User");
const { HttpError, parseObjectId } = require("./http");

const MAX_TEXT_CHARS = 2000;
const MAX_IMAGE_CHARS = 700 * 1024; // the image is sent as a data URL (about 500 KB of picture)
const IMAGE_PATTERN = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

// Chat logic shared by the REST routes and the Socket.io handler.
function createChatService({ vault }) {
  function toJson(msg) {
    const content = vault
      .open({ ciphertext: msg.ciphertext, iv: msg.iv, tag: msg.tag, wrappedKey: msg.wrappedKey }, `msg:${msg._id}`)
      .toString("utf8");
    return {
      id: msg._id.toString(),
      from: msg.from.toString(),
      to: msg.to.toString(),
      kind: msg.kind,
      content,
      createdAt: msg.createdAt,
    };
  }

  function validate(kind, content) {
    if (kind !== "text" && kind !== "image") throw new HttpError(400, "Unknown message type");
    if (typeof content !== "string") throw new HttpError(400, "Message content is required");
    if (kind === "text") {
      const text = content.trim();
      if (!text) throw new HttpError(400, "Message is empty");
      if (text.length > MAX_TEXT_CHARS) throw new HttpError(400, `Message is longer than ${MAX_TEXT_CHARS} characters`);
      return text;
    }
    if (content.length > MAX_IMAGE_CHARS) throw new HttpError(413, "Image is too large (max about 500 KB)");
    if (!IMAGE_PATTERN.test(content)) throw new HttpError(400, "Only PNG, JPEG, GIF or WebP images are allowed");
    return content;
  }

  async function send(fromUser, toIdRaw, kind, rawContent) {
    const toId = parseObjectId(toIdRaw, "user id");
    if (toId.equals(fromUser._id)) throw new HttpError(400, "You cannot message yourself");
    const content = validate(kind, rawContent);

    const recipient = await User.findById(toId);
    if (!recipient) throw new HttpError(404, "User not found");
    if (fromUser.blocked.some((id) => id.equals(toId))) {
      throw new HttpError(403, "You blocked this user. Unblock them to send messages.");
    }
    if (recipient.blocked.some((id) => id.equals(fromUser._id))) {
      throw new HttpError(403, "You can't message this user");
    }

    const _id = new mongoose.Types.ObjectId();
    const sealed = vault.seal(Buffer.from(content, "utf8"), `msg:${_id}`);
    const msg = await Message.create({ _id, from: fromUser._id, to: toId, kind, ...sealed });
    return toJson(msg);
  }

  async function history(user, otherIdRaw, { before, limit } = {}) {
    const otherId = parseObjectId(otherIdRaw, "user id");
    const filter = {
      $or: [
        { from: user._id, to: otherId },
        { from: otherId, to: user._id },
      ],
      deletedFor: { $ne: user._id },
    };
    if (before) {
      const date = new Date(before);
      if (Number.isNaN(date.getTime())) throw new HttpError(400, "Invalid 'before' date");
      filter.createdAt = { $lt: date };
    }
    const size = Math.min(Math.max(Number(limit) || 50, 1), 100);
    const rows = await Message.find(filter).sort({ createdAt: -1, _id: -1 }).limit(size);
    return rows.reverse().map(toJson); // oldest first, ready to display
  }

  // Clears the chat for this user only. The other person still sees it.
  async function clear(user, otherIdRaw) {
    const otherId = parseObjectId(otherIdRaw, "user id");
    await Message.updateMany(
      {
        $or: [
          { from: user._id, to: otherId },
          { from: otherId, to: user._id },
        ],
      },
      { $addToSet: { deletedFor: user._id } }
    );
  }

  return { send, history, clear };
}

module.exports = { createChatService };
