import { BIP39_EN } from "./chat-words";

const WRAP_INFO = new TextEncoder().encode("videal-chat-wrap-v1");
const MSG_INFO = new TextEncoder().encode("videal-chat-msg-v1");
const KDF_ITER = 310_000;

export type WrapBundle = { userId: string; gen: number; ephPub: string; wrap: string; wrapIv: string };

export type ChatPayload = {
  v: 1;
  t: "text" | "file" | "voice" | "system";
  text?: string;
  replyTo?: string;
  files?: { blobId: string; name: string; mime: string; size: number }[];
  voice?: { blobId: string; mime: string; durationMs: number };
  system?: { kind: string; userId?: string; extra?: string };
};

export function b64(data: ArrayBuffer | Uint8Array): string {
  const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  let s = "";
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
}

export function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource));
}

function bytesToBits(bytes: Uint8Array): number[] {
  const bits: number[] = [];
  for (const b of bytes) for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);
  return bits;
}

export async function entropyToMnemonic(entropy: Uint8Array): Promise<string> {
  if (entropy.length !== 16) throw new Error("Нужно 16 байт");
  const hash = await sha256(entropy);
  const bits = bytesToBits(entropy);
  for (let i = 0; i < 4; i++) bits.push((hash[0] >> (7 - i)) & 1);
  const words: string[] = [];
  for (let i = 0; i < 12; i++) {
    let idx = 0;
    for (let j = 0; j < 11; j++) idx = (idx << 1) | bits[i * 11 + j];
    words.push(BIP39_EN[idx]);
  }
  return words.join(" ");
}

export async function mnemonicToEntropy(phrase: string): Promise<Uint8Array> {
  const words = phrase.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length !== 12) throw new Error("Нужно ровно 12 слов");
  const bits: number[] = [];
  for (const w of words) {
    const idx = BIP39_EN.indexOf(w);
    if (idx < 0) throw new Error(`Слова «${w}» нет в списке — проверьте написание`);
    for (let i = 10; i >= 0; i--) bits.push((idx >> i) & 1);
  }
  const entropy = new Uint8Array(16);
  for (let i = 0; i < 128; i++) {
    if (bits[i]) entropy[Math.floor(i / 8)] |= 1 << (7 - (i % 8));
  }
  const hash = await sha256(entropy);
  for (let i = 0; i < 4; i++) {
    const expected = (hash[0] >> (7 - i)) & 1;
    if (bits[128 + i] !== expected) throw new Error("Слова не сходятся — проверьте порядок");
  }
  return entropy;
}

export async function makeMnemonic(): Promise<string> {
  const entropy = crypto.getRandomValues(new Uint8Array(16));
  return entropyToMnemonic(entropy);
}

async function pbkdf2Aes(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: KDF_ITER, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export type IdentityRecord = {
  publicKey: string;
  privatePkcs8: string;
};

export async function generateIdentity(): Promise<IdentityRecord> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const pub = await crypto.subtle.exportKey("raw", pair.publicKey);
  const priv = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  return { publicKey: b64(pub), privatePkcs8: b64(priv) };
}

export async function encryptBackup(privatePkcs8: string, phrase: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await pbkdf2Aes(phrase, salt);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, unb64(privatePkcs8) as BufferSource);
  return {
    encryptedBackup: b64(ct),
    backupIv: b64(iv),
    backupSalt: b64(salt),
    kdfParams: JSON.stringify({ alg: "PBKDF2", iter: KDF_ITER, hash: "SHA-256" }),
  };
}

export async function decryptBackup(
  bundle: { encryptedBackup: string; backupIv: string; backupSalt: string },
  phrase: string,
): Promise<string> {
  const key = await pbkdf2Aes(phrase, unb64(bundle.backupSalt));
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(bundle.backupIv) as BufferSource },
    key,
    unb64(bundle.encryptedBackup) as BufferSource,
  );
  return b64(pt);
}

export async function importPrivate(pkcs8B64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "pkcs8",
    unb64(pkcs8B64) as BufferSource,
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
}

export async function importPublic(rawB64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", unb64(rawB64) as BufferSource, { name: "ECDH", namedCurve: "P-256" }, true, []);
}

async function wrapKeyFromShared(shared: ArrayBuffer): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: WRAP_INFO },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function randomChatKey(): Promise<Uint8Array> {
  return crypto.getRandomValues(new Uint8Array(32));
}

export async function wrapChatKey(chatKey: Uint8Array, recipientPublicB64: string, userId: string, gen: number): Promise<WrapBundle> {
  const eph = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const theirPub = await importPublic(recipientPublicB64);
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: theirPub }, eph.privateKey, 256);
  const aes = await wrapKeyFromShared(shared);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrap = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, chatKey as BufferSource);
  const ephPub = await crypto.subtle.exportKey("raw", eph.publicKey);
  return { userId, gen, ephPub: b64(ephPub), wrap: b64(wrap), wrapIv: b64(iv) };
}

export async function unwrapChatKey(bundle: { ephPub: string; wrap: string; wrapIv: string }, privateKey: CryptoKey): Promise<Uint8Array> {
  const ephPub = await importPublic(bundle.ephPub);
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: ephPub }, privateKey, 256);
  const aes = await wrapKeyFromShared(shared);
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(bundle.wrapIv) as BufferSource },
    aes,
    unb64(bundle.wrap) as BufferSource,
  );
  return new Uint8Array(pt);
}

async function msgAes(chatKey: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", chatKey as BufferSource, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: MSG_INFO },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptBytes(chatKey: Uint8Array, data: Uint8Array): Promise<{ iv: string; ciphertext: string }> {
  const aes = await msgAes(chatKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, data as BufferSource);
  return { iv: b64(iv), ciphertext: b64(ct) };
}

export async function decryptBytes(chatKey: Uint8Array, iv: string, ciphertext: string): Promise<Uint8Array> {
  const aes = await msgAes(chatKey);
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(iv) as BufferSource },
    aes,
    unb64(ciphertext) as BufferSource,
  );
  return new Uint8Array(pt);
}

export async function encryptPayload(chatKey: Uint8Array, payload: ChatPayload): Promise<{ iv: string; ciphertext: string }> {
  return encryptBytes(chatKey, new TextEncoder().encode(JSON.stringify(payload)));
}

export async function decryptPayload(chatKey: Uint8Array, iv: string, ciphertext: string): Promise<ChatPayload> {
  const pt = await decryptBytes(chatKey, iv, ciphertext);
  return JSON.parse(new TextDecoder().decode(pt)) as ChatPayload;
}

export async function encryptBlob(chatKey: Uint8Array, data: ArrayBuffer | Uint8Array): Promise<{ iv: string; bytes: Uint8Array }> {
  const aes = await msgAes(chatKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buf = data instanceof Uint8Array ? (data as BufferSource) : data;
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, buf);
  return { iv: b64(iv), bytes: new Uint8Array(ct) };
}

export async function decryptBlob(chatKey: Uint8Array, iv: string, data: ArrayBuffer): Promise<Uint8Array> {
  const aes = await msgAes(chatKey);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) as BufferSource }, aes, data);
  return new Uint8Array(pt);
}

export const KDF_PARAMS_DEFAULT = JSON.stringify({ alg: "PBKDF2", iter: KDF_ITER, hash: "SHA-256" });
