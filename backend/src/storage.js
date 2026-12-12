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

module.exports = { createDiskStorage };
