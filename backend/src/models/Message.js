const mongoose = require("mongoose");

// One chat message, stored encrypted. "deletedFor" lets one person clear a chat
// on their side without deleting it for the other person.
const messageSchema = new mongoose.Schema(
  {
    from: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    to: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    kind: { type: String, enum: ["text", "image"], default: "text" },
    ciphertext: { type: Buffer, required: true },
    iv: { type: String, required: true },
    tag: { type: String, required: true },
    wrappedKey: { type: String, required: true },
    deletedFor: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  },
  { timestamps: true }
);

messageSchema.index({ from: 1, to: 1, createdAt: -1 });

module.exports = mongoose.models.Message || mongoose.model("Message", messageSchema);
