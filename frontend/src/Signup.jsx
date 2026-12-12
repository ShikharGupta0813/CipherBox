import "./Signup.css";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiFetch } from "./api";
import { createKeyBundle, deriveCredentials, KDF_ITERATIONS } from "./e2e";

function Signup() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const triggerfunction = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (password.length < 8) throw new Error("Password must be at least 8 characters");
      // Make the chat key pair here in the browser. The server gets the public
      // key, and the private key only locked with a key made from the password.
      const { authKey, wrapKey } = await deriveCredentials(username, password, KDF_ITERATIONS);
      const { publicKey, encryptedPrivateKey } = await createKeyBundle(wrapKey);
      await apiFetch("/signup", {
        method: "POST",
        body: { username, name, email, authKey, publicKey, encryptedPrivateKey, kdfIterations: KDF_ITERATIONS },
      });
      navigate("/Login");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="outer-container2">
      <div className="box">
        <div className="left1"></div>
        <div className="right1">
          <h1 className="head">Signup Page</h1>
          <form className="sign" onSubmit={triggerfunction}>
            <input type="text" name="name" placeholder="NAME" className="name" required value={name} onChange={(e) => setName(e.target.value)} />
            <br />
            <input
              type="text"
              name="username"
              placeholder="USERNAME"
              className="username"
              autoComplete="username"
              required
              minLength={3}
              maxLength={30}
              pattern="[A-Za-z0-9_.]{3,30}"
              title="3-30 characters: letters, numbers, _ or ."
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <br />
            <input type="email" name="email" placeholder="Email" className="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <br />
            <input
              type="password"
              name="password"
              placeholder="PASSWORD (min 8 characters)"
              className="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={72}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <br />
            <p className="form-note">
              Your password also locks your chat key. If you forget it, your old chats cannot be recovered.
            </p>
            {error && <p className="form-error">{error}</p>}
            <button name="SignUp" type="submit" className="SignUp" disabled={busy}>
              {busy ? "Creating..." : "SignUp"}
            </button>
            <p className="form-switch">
              Already have an account? <Link to="/Login">Log in</Link>
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}
export default Signup;
