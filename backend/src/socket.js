const { Server } = require("socket.io");
const { userFromToken } = require("./auth");

const room = (userId) => `user:${userId}`;

// Real-time chat. Every connection must send a valid JWT:
//   io(API_URL, { auth: { token } })
// Each user joins a private room, so a message only reaches its sender and receiver.
function attachSocket(httpServer, config, { chat }) {
  const io = new Server(httpServer, {
    cors: { origin: config.clientOrigin, credentials: true },
    maxHttpBufferSize: 1.2e6, // about 1.2 MB, enough for an encrypted small image
  });

  io.use(async (socket, next) => {
    try {
      socket.data.user = await userFromToken(socket.handshake.auth && socket.handshake.auth.token, config);
      next();
    } catch (err) {
      next(new Error(err.message || "Unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    socket.join(room(socket.data.user._id));

    // payload: { to, kind: "text" | "image", envelope }, ack: (response) => {}
    // envelope is already encrypted in the browser; the server cannot read it.
    socket.on("message:send", async (payload, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      try {
        // Reload the user so a block made after connecting is respected.
        const fresh = await userFromToken(socket.handshake.auth.token, config);
        const p = payload || {};
        const message = await chat.send(fresh, p.to, p.kind || "text", p.envelope);
        notify(message);
        reply({ ok: true, message });
      } catch (err) {
        reply({ ok: false, error: err.status ? err.message : "Could not send message" });
      }
    });
  });

  function notify(message) {
    io.to(room(message.from)).to(room(message.to)).emit("message:new", message);
  }

  return { io, notify };
}

module.exports = { attachSocket };
