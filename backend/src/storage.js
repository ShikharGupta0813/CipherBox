const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

// Stores encrypted blobs on local disk under random names.
// The user's original file name is never used in the path, so a name like
// "../../etc/passwd" cannot write outside the storage folder.
const NAME_PATTERN = /^[a-f0-9]{32}\.enc$/;

function createDiskStorage(dir) {
  function fullPath(name) {
    if (!NAME_PATTERN.test(name)) throw new Error("Invalid storage name");
    return path.join(dir, name);
  }

  return {
    async put(buffer) {
      await fs.mkdir(dir, { recursive: true });
      const name = `${crypto.randomBytes(16).toString("hex")}.enc`;
      await fs.writeFile(fullPath(name), buffer, { flag: "wx" });
      return name;
    },
    async get(name) {
      return fs.readFile(fullPath(name));
    },
    async remove(name) {
      await fs.rm(fullPath(name), { force: true });
    },
  };
}

// Same interface, but stores the encrypted blobs in a private Vercel Blob
// store. Used when the app runs on Vercel, where the disk is not kept between
// requests. The data is already encrypted before it gets here, and the store
// is private, so a blob can only be read with the store's token.
function createBlobStorage(blobApi = require("@vercel/blob")) {
  const pathname = (name) => {
    if (!NAME_PATTERN.test(name)) throw new Error("Invalid storage name");
    return `files/${name}`;
  };

  return {
    async put(buffer) {
      const name = `${crypto.randomBytes(16).toString("hex")}.enc`;
      await blobApi.put(pathname(name), buffer, {
        access: "private",
        addRandomSuffix: false,
        contentType: "application/octet-stream",
      });
      return name;
    },
    async get(name) {
      const result = await blobApi.get(pathname(name), { access: "private" });
      if (!result || result.statusCode !== 200 || !result.stream) throw new Error("Encrypted file not found in storage");
      return Buffer.from(await new Response(result.stream).arrayBuffer());
    },
    async remove(name) {
      await blobApi.del(pathname(name));
    },
  };
}

function createStorage(config) {
  return config.storage === "blob" ? createBlobStorage() : createDiskStorage(config.storageDir);
}

module.exports = { createDiskStorage, createBlobStorage, createStorage };
