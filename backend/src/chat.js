const Message = require("./models/Message");
const User = require("./models/User");
const { HttpError, parseObjectId } = require("./http");
const { isBase64, checkPublicKey, checkIv } = require("./keys");

// End-to-end encrypted chat. The browser encrypts every message before it is
// sent, so this service only checks the shape of the "envelope", stores it and
// forwards it. It has no key that can open a message.
//
// Size limits are on the encrypted text (base64), because the server cannot
// see the real message:
//   text  : about 2,000 characters of text
//   image : about 350 KB of picture (a 350 KB file is ~640,000 base64 characters once encrypted)
const MAX_CIPHERTEXT = { text: 12_000, image: 700_000 };

function toJson(msg) {
  return {
    id: msg._id.toString(),
    from: msg.from.toString(),
    to: msg.to.toString(),
    kind: msg.kind,
    ciphertext: msg.ciphertext,
    iv: msg.iv,
    epk: msg.epk,
    keys: msg.keys.map((k) => ({ user: k.user.toString(), wrappedKey: k.wrappedKey, iv: k.iv })),
    createdAt: msg.createdAt,
  };
}

// The envelope must carry exactly one wrapped key for the sender and one for
// the receiver, so both of them (and nobody else) can read the message later.
function checkEnvelope(kind, envelope, fromId, toId) {
  if (kind !== "text" && kind !== "image") throw new HttpError(400, "Unknown message type");
  const e = envelope || {};
  if (!isBase64(e.ciphertext, { min: 24, max: Infinity })) throw new HttpError(400, "Invalid encrypted message");
  if (e.ciphertext.length > MAX_CIPHERTEXT[kind]) {
    throw new HttpError(413, kind === "image" ? "Image is too large (max about 350 KB)" : "Message is too long");
  }
  checkIv(e.iv);
  checkPublicKey(e.epk, "one-time key");

  if (!Array.isArray(e.keys) || e.keys.length !== 2) throw new HttpError(400, "Message must be encrypted for sender and receiver");
  const expected = new Set([fromId.toString(), toId.toString()]);
  const keys = e.keys.map((k) => {
    const entry = k || {};
    if (typeof entry.user !== "string" || !expected.delete(entry.user)) {
      throw new HttpError(400, "Message must be encrypted for sender and receiver");
    }
    // A wrapped 32-byte AES key + 16-byte tag = 48 bytes = 64 base64 characters
    if (!isBase64(entry.wrappedKey, { min: 64, max: 64 })) throw new HttpError(400, "Invalid wrapped key");
    return { user: entry.user, wrappedKey: entry.wrappedKey, iv: checkIv(entry.iv) };
  });

  return { ciphertext: e.ciphertext, iv: e.iv, epk: e.epk, keys };
}

function createChatService() {
  async function send(fromUser, toIdRaw, kind, envelope) {
    const toId = parseObjectId(toIdRaw, "user id");
    if (toId.equals(fromUser._id)) throw new HttpError(400, "You cannot message yourself");

    const recipient = await User.findById(toId);
    if (!recipient) throw new HttpError(404, "User not found");
    if (fromUser.blocked.some((id) => id.equals(toId))) {
      throw new HttpError(403, "You blocked this user. Unblock them to send messages.");
    }
    if (recipient.blocked.some((id) => id.equals(fromUser._id))) {
      throw new HttpError(403, "You can't message this user");
    }

    const sealed = checkEnvelope(kind, envelope, fromUser._id, toId);
    const msg = await Message.create({ version: 2, from: fromUser._id, to: toId, kind, ...sealed });
    return toJson(msg);
  }

  async function history(user, otherIdRaw, { before, limit } = {}) {
    const otherId = parseObjectId(otherIdRaw, "user id");
    const filter = {
      version: 2, // older server-encrypted messages are not shown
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

module.exports = { createChatService, MAX_CIPHERTEXT };
