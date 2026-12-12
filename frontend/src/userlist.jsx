import { useState } from "react";

const UserList = ({ users, onSelectUser, selectedUser, unread, onBlockUser, onDeleteChat }) => {
  const [openSettings, setOpenSettings] = useState(null); // id of the user whose menu is open

  const toggleSettings = (id) => {
    setOpenSettings(openSettings === id ? null : id);
  };

  return (
    <div className="user-list">
      {users.map((user) => (
        <div key={user.id} className="user-item">
          <div className="prof"></div>
          <span
            onClick={() => onSelectUser(user)}
            className={`user-ite ${selectedUser && user.id === selectedUser.id ? "active" : ""}`}
            title={user.name}
          >
            {user.username}
            {unread[user.id] && <span className="unread-dot" title="New message" />}
          </span>

          <span className="settings-icon" onClick={() => toggleSettings(user.id)}>
            ⚙️
          </span>

          {openSettings === user.id && (
            <div className="user-settings">
              <div
                onClick={() => {
                  onBlockUser(user);
                  setOpenSettings(null);
                }}
              >
                {user.blocked ? "Unblock" : "Block"}
              </div>
              <div
                onClick={() => {
                  onDeleteChat(user);
                  setOpenSettings(null);
                }}
              >
                Delete Chat
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export default UserList;
