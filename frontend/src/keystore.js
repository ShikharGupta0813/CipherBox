// Keeps the unlocked private chat key in the browser's IndexedDB, so a page
// refresh does not ask for the password again.
//
// The key is a non-extractable CryptoKey: the page can use it to decrypt, but
// no script can read its bytes or copy it out. It is deleted on logout, and
// also when the app starts without a login (for example after the tab was closed).

const DB_NAME = "cipherbox-keys";
const STORE = "keys";
const KEY_ID = "chat-private-key";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, action) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// Saves the key together with the user id it belongs to.
export function savePrivateKey(userId, privateKey) {
  return run("readwrite", (store) => store.put({ userId, privateKey }, KEY_ID));
}

// Returns the key only if it belongs to this user.
export async function loadPrivateKey(userId) {
  try {
    const entry = await run("readonly", (store) => store.get(KEY_ID));
    return entry && entry.userId === userId ? entry.privateKey : null;
  } catch {
    return null;
  }
}

export async function clearPrivateKey() {
  try {
    await run("readwrite", (store) => store.delete(KEY_ID));
  } catch {
    /* nothing stored */
  }
}
