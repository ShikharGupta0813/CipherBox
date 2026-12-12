
function WriteMessage({ message, setMessage, handleSendMessage, selectedFile, setSelectedFile, selectedUser }) {
  const disabled = !selectedUser || Boolean(selectedUser.blocked) || !selectedUser.publicKey;
  return (
    <div className="write">
      <label className="file-input-label" title={selectedFile ? selectedFile.name : "Attach an image"}>
        {selectedFile ? "🖼" : "🗄"}
        <input
          type="file"
          className="file-input"
          accept="image/png,image/jpeg,image/gif,image/webp"
          onChange={(e) => setSelectedFile(e.target.files[0] || null)}
          onClick={(e) => (e.target.value = null)}
          disabled={disabled}
        />
      </label>
      <input
        type="text"
        className="msg"
        placeholder={selectedUser && selectedUser.blocked ? "Unblock this user to chat" : "Enter Your Message"}
        value={message}
        maxLength={2000}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && handleSendMessage()}
        disabled={disabled}
      />
      <button className="send-btn" onClick={handleSendMessage} disabled={disabled}>
        Send
      </button>
    </div>
  );
}

export default WriteMessage;
