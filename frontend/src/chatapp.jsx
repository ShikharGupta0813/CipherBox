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

const MAX_IMAGE_BYTES = 500 * 1024;

function Chat() {
  const { token1, user, logout } = useContext(AppContext);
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
  const socketRef = useRef(null);
  const selectedRef = useRef(null);
  selectedRef.current = selectedUser;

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
    const socket = io(API_URL, { auth: { token: token1 } });
    socketRef.current = socket;

    socket.on("connect", () => {
      setConnected(true);
      setError("");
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

    socket.on("message:new", (msg) => {
      const otherId = msg.from === (user && user.id) ? msg.to : msg.from;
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
  }, [token1, user, logout, navigate]);

  const handleSelectUser = async (other) => {
    setSelectedUser(other);
    setUnread((u) => ({ ...u, [other.id]: false }));
    setError("");
    try {
      const data = await apiFetch(`/messages/${other.id}`, { token: token1 });
      setUserMessages((prev) => ({ ...prev, [other.id]: data.messages }));
    } catch (err) {
      handleError(err);
    }
  };

  const emitMessage = (kind, content) =>
    new Promise((resolve) => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) {
        resolve({ ok: false, error: "Not connected to the chat server" });
        return;
      }
      socket.emit("message:send", { to: selectedUser.id, kind, content }, resolve);
    });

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

    if (message.trim() !== "") {
      const res = await emitMessage("text", message);
      if (res.ok) setMessage("");
      else setError(res.error);
    }

    if (selectedFile) {
      if (selectedFile.size > MAX_IMAGE_BYTES) {
        setError("Images in chat can be up to 500 KB. Share bigger files from Documents.");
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
            </div>
          )}
          <MessageContainer selectedUser={selectedUser} userMessages={userMessages} myId={user && user.id} />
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
