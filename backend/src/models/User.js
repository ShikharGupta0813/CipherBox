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
    // bcrypt hash. select:false means it is never returned unless asked for.
    password: { type: String, required: true, select: false },
    blocked: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  },
  { timestamps: true }
);

userSchema.methods.toPublic = function toPublic() {
  return { id: this._id.toString(), name: this.name, username: this.username };
};

module.exports = mongoose.models.User || mongoose.model("User", userSchema);
