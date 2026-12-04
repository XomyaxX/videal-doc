const DB = "vd-chat";
const VER = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("identity")) db.createObjectStore("identity");
      if (!db.objectStoreNames.contains("chatKeys")) db.createObjectStore("chatKeys");
      if (!db.objectStoreNames.contains("hidden")) db.createObjectStore("hidden");
      if (!db.objectStoreNames.contains("drafts")) db.createObjectStore("drafts");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export type StoredIdentity = {
  userId: string;
  publicKey: string;
  privatePkcs8: string;
};

export async function idbGetIdentity(userId: string): Promise<StoredIdentity | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction("identity").objectStore("identity").get(userId);
    req.onsuccess = () => resolve((req.result as StoredIdentity) || null);
    req.onerror = () => reject(req.error);
  });
}

export async function idbSetIdentity(row: StoredIdentity): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("identity", "readwrite");
  tx.objectStore("identity").put(row, row.userId);
  await txDone(tx);
}

export async function idbClearIdentity(userId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["identity", "chatKeys"], "readwrite");
  tx.objectStore("identity").delete(userId);
  // leave chatKeys; they still decrypt old gens if present
  await txDone(tx);
}

export async function idbGetChatKey(chatId: string, gen: number): Promise<Uint8Array | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction("chatKeys").objectStore("chatKeys").get(`${chatId}:${gen}`);
    req.onsuccess = () => {
      const v = req.result as string | undefined;
      if (!v) return resolve(null);
      const bin = atob(v);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      resolve(out);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function idbSetChatKey(chatId: string, gen: number, key: Uint8Array): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("chatKeys", "readwrite");
  let s = "";
  for (let i = 0; i < key.length; i++) s += String.fromCharCode(key[i]);
  tx.objectStore("chatKeys").put(btoa(s), `${chatId}:${gen}`);
  await txDone(tx);
}

export async function idbListChatGens(chatId: string): Promise<number[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const out: number[] = [];
    const req = db.transaction("chatKeys").objectStore("chatKeys").openCursor();
    req.onsuccess = () => {
      const cur = req.result;
      if (!cur) return resolve(out.sort((a, b) => a - b));
      const k = String(cur.key);
      if (k.startsWith(`${chatId}:`)) out.push(Number(k.slice(chatId.length + 1)));
      cur.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

export async function idbHideMessage(chatId: string, messageId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("hidden", "readwrite");
  tx.objectStore("hidden").put(1, `${chatId}:${messageId}`);
  await txDone(tx);
}

export async function idbHiddenSet(chatId: string): Promise<Set<string>> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const out = new Set<string>();
    const req = db.transaction("hidden").objectStore("hidden").openCursor();
    req.onsuccess = () => {
      const cur = req.result;
      if (!cur) return resolve(out);
      const k = String(cur.key);
      if (k.startsWith(`${chatId}:`)) out.add(k.slice(chatId.length + 1));
      cur.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

export async function idbGetDraft(chatId: string): Promise<string> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction("drafts").objectStore("drafts").get(chatId);
    req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : "");
    req.onerror = () => reject(req.error);
  });
}

export async function idbSetDraft(chatId: string, text: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("drafts", "readwrite");
  if (text) tx.objectStore("drafts").put(text, chatId);
  else tx.objectStore("drafts").delete(chatId);
  await txDone(tx);
}
