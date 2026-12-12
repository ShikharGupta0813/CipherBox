import "./document.css";
import { useCallback, useContext, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AppContext } from "./appContext";
import { apiFetch, formatBytes } from "./api";

const Docs = () => {
  const { token1, user, logout } = useContext(AppContext);
  const navigate = useNavigate();
  const [selectedFile, setSelectedFile] = useState(null);
  const [inputKey, setInputKey] = useState(0); // resets the file input after upload
  const [status, setStatus] = useState({ text: "", error: false });
  const [busy, setBusy] = useState(false);
  const [owned, setOwned] = useState([]);
  const [shared, setShared] = useState([]);
  const [shareInputs, setShareInputs] = useState({});
  const [preview, setPreview] = useState(null);

  const showStatus = (text, error = false) => setStatus({ text, error });

  // If the token expired, send the user back to log in.
  const handleError = useCallback(
    (err) => {
      if (err.status === 401) {
        logout();
        navigate("/Login");
        return;
      }
      showStatus(err.message, true);
    },
    [logout, navigate]
  );

  const loadFiles = useCallback(async () => {
    try {
      const data = await apiFetch("/files", { token: token1 });
      setOwned(data.owned);
      setShared(data.shared);
    } catch (err) {
      handleError(err);
    }
  }, [token1, handleError]);

  useEffect(() => {
    loadFiles();
  }, [loadFiles]);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      showStatus("Please select a file before uploading.", true);
      return;
    }
    const formData = new FormData();
    formData.append("file", selectedFile);
    setBusy(true);
    showStatus("Encrypting and uploading...");
    try {
      const data = await apiFetch("/files", { token: token1, method: "POST", form: formData });
      showStatus(`"${data.file.name}" was encrypted and stored.`);
      setSelectedFile(null);
      setInputKey((k) => k + 1);
      await loadFiles();
      viewEncrypted(data.file);
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  };

  const download = async (file) => {
    try {
      const res = await apiFetch(`/files/${file.id}/download`, { token: token1, raw: true });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      handleError(err);
    }
  };

  const viewEncrypted = async (file) => {
    try {
      const data = await apiFetch(`/files/${file.id}/encrypted-preview`, { token: token1 });
      setPreview({ file, ...data });
    } catch (err) {
      handleError(err);
    }
  };

  const share = async (file) => {
    const username = (shareInputs[file.id] || "").trim();
    if (!username) return;
    try {
      await apiFetch(`/files/${file.id}/share`, { token: token1, method: "POST", body: { username } });
      setShareInputs((s) => ({ ...s, [file.id]: "" }));
      showStatus(`"${file.name}" is now shared with ${username}.`);
      loadFiles();
    } catch (err) {
      handleError(err);
    }
  };

  const unshare = async (file, person) => {
    try {
      await apiFetch(`/files/${file.id}/share/${person.id}`, { token: token1, method: "DELETE" });
      showStatus(`${person.username} can no longer open "${file.name}".`);
      loadFiles();
    } catch (err) {
      handleError(err);
    }
  };

  const remove = async (file) => {
    if (!window.confirm(`Delete "${file.name}" for good? People you shared it with will lose it too.`)) return;
    try {
      await apiFetch(`/files/${file.id}`, { token: token1, method: "DELETE" });
      if (preview && preview.file.id === file.id) setPreview(null);
      showStatus(`"${file.name}" was deleted.`);
      loadFiles();
    } catch (err) {
      handleError(err);
    }
  };

  return (
    <div className="main2">
      <header className="docs-header">
        <div className="heaD">CipherBox</div>
        <nav className="docs-nav">
          <Link to="/Site">Home</Link>
          <Link to="/Chat">Chat</Link>
          <span className="docs-user">{user ? user.username : ""}</span>
        </nav>
      </header>

      <form className="upload" onSubmit={handleUpload}>
        <input key={inputKey} type="file" onChange={(e) => setSelectedFile(e.target.files[0] || null)} />
        <button type="submit" disabled={busy || !selectedFile}>
          {busy ? "Uploading..." : "Encrypt & Upload"}
        </button>
        {status.text && <span className={status.error ? "status error" : "status"}>{status.text}</span>}
      </form>

      <div className="main3">
        <section className="normal">
          <h2>My files</h2>
          {owned.length === 0 && <p className="empty">No files yet. Upload one above.</p>}
          {owned.map((file) => (
            <div className="file-row" key={file.id}>
              <div className="file-info">
                <span className="file-name">{file.name}</span>
                <span className="file-meta">
                  {formatBytes(file.size)} · {new Date(file.createdAt).toLocaleString()}
                </span>
                <div className="chips">
                  {file.sharedWith.length === 0 && <span className="file-meta">Not shared</span>}
                  {file.sharedWith.map((person) => (
                    <span className="chip" key={person.id}>
                      {person.username}
                      <button type="button" title="Stop sharing" onClick={() => unshare(file, person)}>
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>
              <div className="file-actions">
                <button type="button" onClick={() => download(file)}>Download</button>
                <button type="button" onClick={() => viewEncrypted(file)}>View encrypted</button>
                <button type="button" className="danger" onClick={() => remove(file)}>Delete</button>
                <form
                  className="share-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    share(file);
                  }}
                >
                  <input
                    type="text"
                    placeholder="username to share with"
                    value={shareInputs[file.id] || ""}
                    onChange={(e) => setShareInputs((s) => ({ ...s, [file.id]: e.target.value }))}
                  />
                  <button type="submit">Share</button>
                </form>
              </div>
            </div>
          ))}

          <h2>Shared with me</h2>
          {shared.length === 0 && <p className="empty">Nobody has shared a file with you yet.</p>}
          {shared.map((file) => (
            <div className="file-row" key={file.id}>
              <div className="file-info">
                <span className="file-name">{file.name}</span>
                <span className="file-meta">
                  from {file.owner ? file.owner.username : "unknown"} · {formatBytes(file.size)}
                </span>
              </div>
              <div className="file-actions">
                <button type="button" onClick={() => download(file)}>Download</button>
                <button type="button" onClick={() => viewEncrypted(file)}>View encrypted</button>
              </div>
            </div>
          ))}
        </section>

        <section className="encrypted">
          <h2>Encrypted view</h2>
          {!preview && <p className="empty">Pick &quot;View encrypted&quot; on a file to see how it is stored on the server.</p>}
          {preview && (
            <>
              <p className="file-meta">
                {preview.file.name} · {preview.algorithm.toUpperCase()} · {formatBytes(preview.encryptedSize)} on disk
              </p>
              <p className="explain">
                This is the first part of the file exactly as it sits on the server. Without the key it is
                unreadable. Download decrypts it for you.
              </p>
              <pre className="hex">{preview.previewHex.match(/.{1,32}/g).join("\n")}</pre>
            </>
          )}
        </section>
      </div>
    </div>
  );
};

export default Docs;
