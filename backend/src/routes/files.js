const express = require("express");
const multer = require("multer");
const mongoose = require("mongoose");
const File = require("../models/File");
const User = require("../models/User");
const { requireAuth } = require("../auth");
const { HttpError, asyncHandler, parseObjectId } = require("../http");

const PREVIEW_BYTES = 256;

function cleanFileName(name) {
  // Multer reads the name as latin1; turn it back into proper UTF-8 text.
  const utf8 = Buffer.from(name || "file", "latin1").toString("utf8");
  // Drop folder parts and control characters.
  const base = utf8.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (base || "file").slice(0, 255);
}

function userSummary(u) {
  return u && u.username ? { id: u._id.toString(), name: u.name, username: u.username } : null;
}

function fileToJson(file, viewerId) {
  const isOwner = file.owner._id.equals(viewerId);
  return {
    id: file._id.toString(),
    name: file.originalName,
    size: file.size,
    mimeType: file.mimeType,
    createdAt: file.createdAt,
    owner: userSummary(file.owner),
    isOwner,
    // Only the owner can see who else has the file.
    sharedWith: isOwner ? file.sharedWith.map(userSummary).filter(Boolean) : undefined,
  };
}

function fileRoutes(config, { vault, storage }) {
  const router = express.Router();
  router.use(requireAuth(config));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxFileBytes, files: 1 },
  });

  // Loads a file the user may read (owner or shared with them). Anything else
  // is "not found", so people cannot probe which file ids exist.
  async function findReadable(req) {
    const id = parseObjectId(req.params.id, "file id");
    const file = await File.findOne({
      _id: id,
      $or: [{ owner: req.user._id }, { sharedWith: req.user._id }],
    });
    if (!file) throw new HttpError(404, "File not found");
    return file;
  }

  async function findOwned(req) {
    const id = parseObjectId(req.params.id, "file id");
    const file = await File.findOne({ _id: id, owner: req.user._id });
    if (!file) throw new HttpError(404, "File not found");
    return file;
  }

  router.post(
    "/",
    upload.single("file"),
    asyncHandler(async (req, res) => {
      if (!req.file) throw new HttpError(400, 'Please attach a file in the "file" field');

      const _id = new mongoose.Types.ObjectId();
      const sealed = vault.seal(req.file.buffer, `file:${_id}`);
      const storageName = await storage.put(sealed.ciphertext);

      let file;
      try {
        file = await File.create({
          _id,
          owner: req.user._id,
          originalName: cleanFileName(req.file.originalname),
          mimeType: req.file.mimetype || "application/octet-stream",
          size: req.file.size,
          storageName,
          encryptedSize: sealed.ciphertext.length,
          iv: sealed.iv,
          tag: sealed.tag,
          wrappedKey: sealed.wrappedKey,
        });
      } catch (err) {
        await storage.remove(storageName); // do not leave orphan blobs behind
        throw err;
      }
      await file.populate("owner", "name username");
      res.status(201).json({ file: fileToJson(file, req.user._id) });
    })
  );

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const [owned, shared] = await Promise.all([
        File.find({ owner: req.user._id })
          .sort({ createdAt: -1 })
          .populate("owner", "name username")
          .populate("sharedWith", "name username"),
        File.find({ sharedWith: req.user._id })
          .sort({ createdAt: -1 })
          .populate("owner", "name username"),
      ]);
      res.json({
        owned: owned.map((f) => fileToJson(f, req.user._id)),
        shared: shared.map((f) => fileToJson(f, req.user._id)),
      });
    })
  );

  // Decrypts on the server and sends the original file as a download.
  router.get(
    "/:id/download",
    asyncHandler(async (req, res) => {
      const file = await findReadable(req);
      const ciphertext = await storage.get(file.storageName);
      let plain;
      try {
        plain = vault.open({ ciphertext, iv: file.iv, tag: file.tag, wrappedKey: file.wrappedKey }, `file:${file._id}`);
      } catch {
        throw new HttpError(500, "File could not be decrypted (it may have been tampered with)");
      }
      res.attachment(file.originalName); // always a download, never rendered in the browser
      res.type("application/octet-stream");
      res.set("Cache-Control", "no-store");
      res.send(plain);
    })
  );

  // Shows the first bytes exactly as they are stored on disk, to prove the
  // content is encrypted. Safe to show: without the key it is just noise.
  router.get(
    "/:id/encrypted-preview",
    asyncHandler(async (req, res) => {
      const file = await findReadable(req);
      const ciphertext = await storage.get(file.storageName);
      res.json({
        algorithm: vault.algorithm,
        encryptedSize: ciphertext.length,
        previewHex: ciphertext.subarray(0, PREVIEW_BYTES).toString("hex"),
      });
    })
  );

  router.post(
    "/:id/share",
    asyncHandler(async (req, res) => {
      const file = await findOwned(req);
      const username = typeof req.body.username === "string" ? req.body.username.trim().toLowerCase() : "";
      if (!username) throw new HttpError(400, "Username is required");
      const target = await User.findOne({ username });
      if (!target) throw new HttpError(404, "No user with that username");
      if (target._id.equals(req.user._id)) throw new HttpError(400, "You already own this file");

      await File.updateOne({ _id: file._id }, { $addToSet: { sharedWith: target._id } });
      const updated = await File.findById(file._id)
        .populate("owner", "name username")
        .populate("sharedWith", "name username");
      res.json({ file: fileToJson(updated, req.user._id) });
    })
  );

  router.delete(
    "/:id/share/:userId",
    asyncHandler(async (req, res) => {
      const file = await findOwned(req);
      const userId = parseObjectId(req.params.userId, "user id");
      await File.updateOne({ _id: file._id }, { $pull: { sharedWith: userId } });
      const updated = await File.findById(file._id)
        .populate("owner", "name username")
        .populate("sharedWith", "name username");
      res.json({ file: fileToJson(updated, req.user._id) });
    })
  );

  router.delete(
    "/:id",
    asyncHandler(async (req, res) => {
      const file = await findOwned(req);
      await File.deleteOne({ _id: file._id });
      await storage.remove(file.storageName);
      res.json({ deleted: true });
    })
  );

  return router;
}

module.exports = { fileRoutes };
