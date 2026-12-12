import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { io } from "socket.io-client";
import "./chatapp.css";
import Search from "./searchbar";
import UserList from "./userlist";
import MessageContainer from "./messages";
import WriteMessage from "./write";
import { AppContext } from "./appContext";
import { API_URL, apiFetch } from "./api";
import { decryptMessage, encryptMessage, fingerprint } from "./e2e";

const MAX_IMAGE_BYTES = 350 * 1024;
const MAX_TEXT_CHARS = 2000;
const IMAGE_PATTERN = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const SEEN_KEYS = "cipherbox.seenKeys";

// Remembers the first public key we saw for each user ("trust on first use").
// If the server ever hands out a different key, we warn: it could be a fake key.
function checkKnownKey(userId, publicKey) {
  let seen = {};
  try {
    seen = JSON.parse(localStorage.getItem(SEEN_KEYS)) || {};
  } catch {
    seen = {};
  }
  if (!seen[userId]) {
    seen[userId] = publicKey;
    localStorage.setItem(SEEN_KEYS, JSON.stringify(seen));
    return true;
  }
  return seen[userId] === publicKey;
}

function Chat() {
  const { token1, user, privateKey, logout } = useContext(AppContext);
  const navigate = useNavigate();
  const [message, setMessage] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [users, setUsers] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null); // a user object
  const [userMessages, setUserMessages] = useState({}); // { [userId]: [messages] }
  const [unread, setUnread] = useState({}); // { [userId]: true }
  const [searchTerm, setSearchTerm] = useState("");
  const [error, setError] = useState("");
  const [connected, setConnected] = useState(false);
  const [safety, setSafety] = useState(null); // { code, changed } for the selected user
  const [myCode, setMyCode] = useState("");
  const socketRef = useRef(null);
  const selectedRef = useRef(null);
  selectedRef.current = selectedUser;
  const userMessagesRef = useRef({});
  userMessagesRef.current = userMessages;
  const refreshRef = useRef(() => {});

  const handleError = useCallback(
    (err) => {
      if (err.status === 401) {
        logout();
        navigate("/Login");
        return;
      }
      setError(err.message);
    },
    [logout, navigate]
  );

  const myId = user && user.id;

  // Decrypt one message from the server with my private key. The browser
  // checks the content itself, because the server cannot see it.
  const openMessage = useCallback(
    async (msg) => {
      const base = { id: msg.id, from: msg.from, to: msg.to, kind: msg.kind, createdAt: msg.createdAt };
      try {
        const content = await decryptMessage(msg, myId, privateKey);
        if (msg.kind === "image" && !IMAGE_PATTERN.test(content)) throw new Error("not an image");
        if (msg.kind === "text" && content.length > MAX_TEXT_CHARS) throw new Error("too long");
        return { ...base, content };
      } catch {
        return { ...base, kind: "text", content: "Could not decrypt this message", failed: true };
      }
    },
    [myId, privateKey]
  );

  useEffect(() => {
    if (user && user.publicKey) fingerprint(user.publicKey).then(setMyCode);
  }, [user]);

  const loadUsers = useCallback(async () => {
    try {
      const data = await apiFetch("/users", { token: token1 });
      setUsers(data.users);
    } catch (err) {
      handleError(err);
    }
  }, [token1, handleError]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  // One live connection for the whole page. The server checks the token.
  useEffect(() => {
    if (!privateKey) return undefined; // nothing can be read without the key
    // WebSocket only (no long-polling fallback): this is what Vercel supports,
    // and it also works locally.
    const socket = io(API_URL, { auth: { token: token1 }, transports: ["websocket"] });
    socketRef.current = socket;

    socket.on("connect", () => {
      setConnected(true);
      setError("");
      refreshRef.current(); // catch up on anything missed while disconnected
    });
    socket.on("disconnect", () => setConnected(false));
    socket.on("connect_error", (err) => {
      setConnected(false);
      if (/token|user/i.test(err.message)) {
        logout();
        navigate("/Login");
      } else {
        setError("Chat server is not reachable. Retrying...");
      }
    });

    socket.on("message:new", async (encrypted) => {
      const msg = await openMessage(encrypted);
      const otherId = msg.from === myId ? msg.to : msg.from;
      setUserMessages((prev) => {
        const list = prev[otherId] || [];
        if (list.some((m) => m.id === msg.id)) return prev; // already shown
        return { ...prev, [otherId]: [...list, msg] };
      });
      const current = selectedRef.current;
      if (!current || current.id !== otherId) {
        setUnread((u) => ({ ...u, [otherId]: true }));
      }
    });

    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [token1, myId, privateKey, openMessage, logout, navigate]);

  // Loads the open chat again and adds messages we don't have yet. When the
  // app runs on several servers (like on Vercel), a live message can miss us,
  // so this small check every few seconds makes sure it still shows up.
  const refreshOpenChat = useCallback(async () => {
    const current = selectedRef.current;
    if (!current || !privateKey) return;
    try {
      const data = await apiFetch(`/messages/${current.id}`, { token: token1 });
      const known = new Set((userMessagesRef.current[current.id] || []).map((m) => m.id));
      const fresh = data.messages.filter((m) => !known.has(m.id));
      if (fresh.length === 0) return;
      const opened = await Promise.all(fresh.map(openMessage));
      setUserMessages((prev) => {
        const list = prev[current.id] || [];
        const ids = new Set(list.map((m) => m.id));
        const merged = [...list, ...opened.filter((m) => !ids.has(m.id))];
        merged.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        return { ...prev, [current.id]: merged };
      });
    } catch {
      /* the next check will try again */
    }
  }, [token1, privateKey, openMessage]);
  refreshRef.current = refreshOpenChat;

  useEffect(() => {
    const timer = setInterval(() => refreshRef.current(), 5000);
    return () => clearInterval(timer);
  }, []);

  const handleSelectUser = async (other) => {
    setSelectedUser(other);
    setUnread((u) => ({ ...u, [other.id]: false }));
    setError("");
    setSafety(null);
    if (other.publicKey) {
      const changed = !checkKnownKey(other.id, other.publicKey);
      fingerprint(other.publicKey).then((code) => setSafety({ code, changed }));
    }
    try {
      const data = await apiFetch(`/messages/${other.id}`, { token: token1 });
      const opened = await Promise.all(data.messages.map(openMessage));
      setUserMessages((prev) => ({ ...prev, [other.id]: opened }));
    } catch (err) {
      handleError(err);
    }
  };

  // Encrypt in the browser for the receiver and for me, then send. The server
  // only ever gets the encrypted envelope.
  const emitMessage = async (kind, content) => {
    const socket = socketRef.current;
    if (!socket || !socket.connected) return { ok: false, error: "Not connected to the chat server" };
    let envelope;
    try {
      envelope = await encryptMessage(content, [
        { id: selectedUser.id, publicKey: selectedUser.publicKey },
        { id: myId, publicKey: user.publicKey },
      ]);
    } catch {
      return { ok: false, error: "Could not encrypt the message" };
    }
    return new Promise((resolve) => socket.emit("message:send", { to: selectedUser.id, kind, envelope }, resolve));
  };

  const readAsDataUrl = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const handleSendMessage = async () => {
    if (!selectedUser) return;
    setError("");

    if (!selectedUser.publicKey || !user.publicKey) {
      setError("This account has no chat key yet. It needs to sign up again.");
      return;
    }

    const text = message.trim();
    if (text.length > MAX_TEXT_CHARS) {
      setError(`Messages can be up to ${MAX_TEXT_CHARS} characters.`);
      return;
    }
    if (text !== "") {
      const res = await emitMessage("text", text);
      if (res.ok) setMessage("");
      else setError(res.error);
    }

    if (selectedFile) {
      if (selectedFile.size > MAX_IMAGE_BYTES) {
        setError("Images in chat can be up to 350 KB. Share bigger files from Documents.");
      } else {
        const dataUrl = await readAsDataUrl(selectedFile);
        const res = await emitMessage("image", dataUrl);
        if (!res.ok) setError(res.error);
      }
      setSelectedFile(null);
    }
  };

  const handleBlockUser = async (other) => {
    try {
      await apiFetch(`/users/${other.id}/block`, { token: token1, method: other.blocked ? "DELETE" : "POST" });
      const updated = { ...other, blocked: !other.blocked };
      setUsers((list) => list.map((u) => (u.id === other.id ? updated : u)));
      if (selectedUser && selectedUser.id === other.id) setSelectedUser(updated);
    } catch (err) {
      handleError(err);
    }
  };

  const handleDeleteChat = async (other) => {
    if (!window.confirm(`Clear your chat with ${other.username}? They will still see it.`)) return;
    try {
      await apiFetch(`/messages/${other.id}`, { token: token1, method: "DELETE" });
      setUserMessages((prev) => ({ ...prev, [other.id]: [] }));
    } catch (err) {
      handleError(err);
    }
  };

  if (privateKey === undefined) {
    return <div className="outer-container3"><p className="chat-hint">Unlocking your chat key...</p></div>;
  }
  if (!privateKey) {
    return (
      <div className="outer-container3">
        <div className="chat-locked">
          <h2>Your chat key is locked</h2>
          <p>Messages are end-to-end encrypted. Log in again with your password to unlock them on this device.</p>
          <button
            onClick={() => {
              logout();
              navigate("/Login");
            }}
          >
            Log in again
          </button>
        </div>
      </div>
    );
  }

  const term = searchTerm.toLowerCase();
  const filteredUsers = users.filter(
    (u) => u.username.toLowerCase().includes(term) || u.name.toLowerCase().includes(term)
  );

  return (
    <div className="outer-container3">
      <div className="chat-container">
        <div className="user-list-container">
          <div className="chat-top">
            <Link to="/Site">Home</Link>
            <Link to="/Docs">Documents</Link>
          </div>
          <div className="chat-me">
            {user ? user.username : ""} <span className={connected ? "dot online" : "dot"} title={connected ? "Connected" : "Offline"} />
            {myCode && (
              <div className="e2e-note" title="Your friend sees this same code in their chat with you.">
                My safety code: <code>{myCode}</code>
              </div>
            )}
          </div>
          <Search searchTerm={searchTerm} setSearchTerm={setSearchTerm} />
          {users.length === 0 && <p className="chat-hint">No other users yet. Ask a friend to sign up.</p>}
          <UserList
            users={filteredUsers}
            onSelectUser={handleSelectUser}
            selectedUser={selectedUser}
            unread={unread}
            onBlockUser={handleBlockUser}
            onDeleteChat={handleDeleteChat}
          />
        </div>

        <div className="mainbox">
          {selectedUser && (
            <div className="chat-header">
              Chat with {selectedUser.name} (@{selectedUser.username})
              {selectedUser.blocked && <span className="blocked-tag">blocked</span>}
              <div className="e2e-note">
                🔒 End-to-end encrypted.{" "}
                {selectedUser.publicKey ? (
                  <span title="Compare this code with your friend (in person or on a call). If it matches, nobody swapped their key.">
                    Safety code: <code>{safety ? safety.code : "..."}</code>
                  </span>
                ) : (
                  <span>This user must sign up again before you can chat.</span>
                )}
              </div>
              {safety && safety.changed && (
                <div className="chat-error">
                  Warning: this user&apos;s key has changed since you last chatted. Check the safety code with them before
                  sending anything private.
                </div>
              )}
            </div>
          )}
          <MessageContainer selectedUser={selectedUser} userMessages={userMessages} myId={myId} />
          {error && <div className="chat-error">{error}</div>}
          <WriteMessage
            message={message}
            setMessage={setMessage}
            handleSendMessage={handleSendMessage}
            selectedFile={selectedFile}
            setSelectedFile={setSelectedFile}
            selectedUser={selectedUser}
          />
        </div>
      </div>
    </div>
  );
}

export default Chat;
