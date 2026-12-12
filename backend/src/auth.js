const jwt = require("jsonwebtoken");
const User = require("./models/User");
const { HttpError } = require("./http");

function signToken(user, config) {
  return jwt.sign({ sub: user._id.toString() }, config.jwtSecret, {
    algorithm: "HS256",
    expiresIn: config.jwtExpiresIn,
  });
}

// Checks the token and loads the user. Used by HTTP routes and by the socket.
async function userFromToken(token, config) {
  if (!token) throw new HttpError(401, "Token missing");
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] });
  } catch {
    throw new HttpError(401, "Invalid or expired token");
  }
  const user = await User.findById(payload.sub);
  if (!user) throw new HttpError(401, "User no longer exists");
  return user;
}

function requireAuth(config) {
  return async (req, res, next) => {
    try {
      const header = req.headers.authorization || "";
      const [scheme, token] = header.split(" ");
      if (scheme !== "Bearer") throw new HttpError(401, "Authorization header missing");
      req.user = await userFromToken(token, config);
      next();
    } catch (err) {
      next(err);
    }
  };
}

module.exports = { signToken, userFromToken, requireAuth };
