import { useCallback, useState } from "react";
import { BrowserRouter as Router, Navigate, Route, Routes } from "react-router-dom";
import { AppContext } from "./appContext";
import Signup from "./Signup.jsx";
import Login from "./Login.jsx";
import Chat from "./chatapp.jsx";
import LoadingAnimation from "./Loading.jsx";
import Site from "./site.jsx";
import Docs from "./document.jsx";

const TOKEN_KEY = "cipherbox.token";
const USER_KEY = "cipherbox.user";

// The login token is kept in sessionStorage: it survives a page refresh but is
// gone when the browser tab is closed.
function readUser() {
  try {
    return JSON.parse(sessionStorage.getItem(USER_KEY)) || null;
  } catch {
    return null;
  }
}

function RequireAuth({ islogged, children }) {
  return islogged ? children : <Navigate to="/Login" replace />;
}

function App() {
  const [token1, setTokenState] = useState(() => sessionStorage.getItem(TOKEN_KEY) || "");
  const [user, setUserState] = useState(readUser);
  const islogged = Boolean(token1);

  const login = useCallback((token, userInfo) => {
    sessionStorage.setItem(TOKEN_KEY, token);
    sessionStorage.setItem(USER_KEY, JSON.stringify(userInfo));
    setTokenState(token);
    setUserState(userInfo);
  }, []);

  const logout = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
    setTokenState("");
    setUserState(null);
  }, []);

  return (
    <AppContext.Provider value={{ token1, user, islogged, login, logout }}>
      <Router>
        <Routes>
          <Route path="/" element={<LoadingAnimation />} />
          <Route path="/Site" element={<Site />} />
          <Route path="/Login" element={<Login />} />
          <Route path="/SignUp" element={<Signup />} />
          <Route
            path="/Docs"
            element={
              <RequireAuth islogged={islogged}>
                <Docs />
              </RequireAuth>
            }
          />
          <Route
            path="/Chat"
            element={
              <RequireAuth islogged={islogged}>
                <Chat />
              </RequireAuth>
            }
          />
          <Route path="*" element={<Navigate to="/Site" replace />} />
        </Routes>
      </Router>
    </AppContext.Provider>
  );
}

export default App;
