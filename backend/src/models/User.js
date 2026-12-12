const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9_.]{3,30}$/,
    },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    // bcrypt hash of the "auth key" the browser derives from the password.
    // The real password never reaches the server. select:false = never returned by default.
    password: { type: String, required: true, select: false },
    // End-to-end chat keys. The public key is shared with other users. The
    // private key is stored only encrypted with a key that lives in the
    // user's browser, so the server cannot read it.
    publicKey: { type: String, required: true },
    encryptedPrivateKey: {
      ciphertext: { type: String, required: true },
      iv: { type: String, required: true },
    },
    kdfIterations: { type: Number, required: true },
    blocked: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  },
  { timestamps: true }
);

userSchema.methods.toPublic = function toPublic() {
  return {
    id: this._id.toString(),
    name: this.name,
    username: this.username,
    publicKey: this.publicKey || null,
  };
};

// Only ever sent to the user themselves, so they can unlock their key on any device.
userSchema.methods.keyBundle = function keyBundle() {
  return {
    encryptedPrivateKey: this.encryptedPrivateKey,
    kdfIterations: this.kdfIterations,
  };
};

module.exports = mongoose.models.User || mongoose.model("User", userSchema);
