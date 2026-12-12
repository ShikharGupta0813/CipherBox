const mongoose = require("mongoose");

// Metadata for one encrypted file. The file content lives on disk, encrypted.
// Only the wrapped (encrypted) data key is stored here, never the plain key.
const fileSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    originalName: { type: String, required: true, maxlength: 255 },
    mimeType: { type: String, default: "application/octet-stream" },
    size: { type: Number, required: true },
    storageName: { type: String, required: true },
    encryptedSize: { type: Number, required: true },
    iv: { type: String, required: true },
    tag: { type: String, required: true },
    wrappedKey: { type: String, required: true },
    sharedWith: [{ type: mongoose.Schema.Types.ObjectId, ref: "User", index: true }],
  },
  { timestamps: true }
);

module.exports = mongoose.models.File || mongoose.model("File", fileSchema);
