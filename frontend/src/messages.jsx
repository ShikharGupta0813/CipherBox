import { useRef, useEffect } from "react";

function MessageContainer({ selectedUser, userMessages, myId }) {
  const messageEndRef = useRef(null);

  // Scroll to the newest message when messages change.
  useEffect(() => {
    if (messageEndRef.current) {
      messageEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [userMessages, selectedUser]);

  const list = selectedUser ? userMessages[selectedUser.id] || [] : [];

  return (
    <div className="message-container">
      {selectedUser ? (
        list.map((msg) => (
          <div key={msg.id} className={`message ${msg.from === myId ? "sent" : "received"}-message`}>
            {msg.kind === "image" ? (
              <img src={msg.content} alt="shared in chat" className="media-message" />
            ) : (
              <div className={msg.failed ? "message-content failed" : "message-content"}>{msg.content}</div>
            )}
            <div className="message-time">{new Date(msg.createdAt).toLocaleTimeString()}</div>
          </div>
        ))
      ) : (
        <div className="no-user-selected">Please select a user to chat</div>
      )}
      <div ref={messageEndRef} />
    </div>
  );
}

export default MessageContainer;
