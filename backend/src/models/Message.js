const mongoose = require("mongoose");

// One end-to-end encrypted chat message. The server stores it but cannot read it:
//   ciphertext + iv : the message, encrypted with a random AES-256-GCM key
//   epk             : a one-time public key used to wrap that AES key
//   keys            : the AES key, wrapped separately for the sender and the receiver
// "deletedFor" lets one person clear a chat on their side only.
//
// version 2 = end-to-end. Older server-encrypted messages (no version) are ignored.
const messageSchema = new mongoose.Schema(
  {
    version: { type: Number, default: 2 },
    from: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    to: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    kind: { type: String, enum: ["text", "image"], default: "text" },
    ciphertext: { type: String, required: true },
    iv: { type: String, required: true },
    epk: { type: String, required: true },
    keys: [
      {
        _id: false,
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        wrappedKey: { type: String, required: true },
        iv: { type: String, required: true },
      },
    ],
    deletedFor: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  },
  { timestamps: true }
);

messageSchema.index({ from: 1, to: 1, createdAt: -1 });

module.exports = mongoose.models.Message || mongoose.model("Message", messageSchema);
