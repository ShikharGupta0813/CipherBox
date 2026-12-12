import { useState, useContext } from "react";
import { AppContext } from "./appContext";
import { Link, useNavigate } from "react-router-dom";
import { apiFetch } from "./api";
import { deriveCredentials, KDF_ITERATIONS, unlockPrivateKey } from "./e2e";
import "./Login.css";

function Login() {
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { login } = useContext(AppContext);

  const togglePasswordVisibility = () => {
    setShowPassword(!showPassword);
  };

  const logfunction = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      // The password never leaves the browser. It is turned into:
      //  - authKey: sent to the server to log in
      //  - wrapKey: stays here and unlocks the private chat key
      const { authKey, wrapKey } = await deriveCredentials(username, password, KDF_ITERATIONS);
      const data = await apiFetch("/login", { method: "POST", body: { username, authKey } });
      let privateKey;
      try {
        privateKey = await unlockPrivateKey(wrapKey, data.keys.encryptedPrivateKey);
      } catch {
        throw new Error("Could not unlock your chat key. Please try again.");
      }
      await login(data.token, data.user, privateKey);
      navigate("/Site");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="outer-container">
      <div className="container">
        <div className="left"></div>
        <div className="right">
          <h1>Login Page</h1>

          <form className="log" onSubmit={logfunction}>
            <div className="input-container">
              <i className="icon1">👤</i>
              <input
                type="text"
                name="username"
                placeholder="USERNAME"
                className="username"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
            <br />

            <div className="pssword-container">
              <i className="icon">🔒</i>
              <input
                type={showPassword ? "text" : "password"}
                name="password"
                placeholder="PASSWORD"
                className="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <span className="eye-icon" onClick={togglePasswordVisibility}>
                {showPassword ? "👁️" : "🙈"}
              </span>
            </div>
            <br />

            {error && <p className="form-error">{error}</p>}
            <button name="LogIn" className="LogIn" type="submit" disabled={busy}>
              {busy ? "Unlocking..." : "Log In"}
            </button>
            <p className="form-switch">
              New here? <Link to="/SignUp">Create an account</Link>
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}

export default Login;
