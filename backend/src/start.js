require("dotenv").config({ path: require("path").join(__dirname, "..", ".env"), quiet: true });
const mongoose = require("mongoose");
const { loadConfig } = require("./config");
const { createServer } = require("./createServer");

async function main() {
  const config = loadConfig();
  await mongoose.connect(config.mongoUri);
  console.log("MongoDB connected");

  const { httpServer } = createServer(config);
  httpServer.listen(config.port, () => {
    console.log(`CipherBox API and chat running on http://localhost:${config.port}`);
  });
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
