// Entry point for Vercel. Vercel runs this file as a function and serves the
// exported HTTP server (Express + Socket.io). Locally, use `npm start`
// (src/start.js) instead.
// Vercel only accepts an entry file that imports Express itself, so this
// line is what lets it find and run this file.
require("express");
const mongoose = require("mongoose");
const { loadConfig } = require("./src/config");
const { createServer } = require("./src/createServer");

const config = loadConfig();

// Mongoose waits for this connection before running queries, so requests
// that arrive while it connects are simply held for a moment.
mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10000 }).catch((err) => {
  console.error("MongoDB connection failed:", err.message);
});

const { httpServer } = createServer(config);

module.exports = httpServer;
