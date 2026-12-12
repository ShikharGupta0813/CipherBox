const mongoose = require("mongoose");

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Express 4 does not catch errors thrown in async handlers, so wrap them.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function parseObjectId(value, what = "id") {
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) {
    throw new HttpError(400, `Invalid ${what}`);
  }
  return new mongoose.Types.ObjectId(value);
}

module.exports = { HttpError, asyncHandler, parseObjectId };
