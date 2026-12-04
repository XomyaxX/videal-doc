import {
  decryptBackup,
  decryptPayload,
  encryptBackup,
  generateIdentity,
  importPrivate,
  makeMnemonic,
  unwrapChatKey,
  wrapChatKey,
  type ChatPayload,
  type WrapBundle,
} from "./chat-crypto";
import { idbGetChatKey, idbGetIdentity, idbSetChatKey, idbSetIdentity, type StoredIdentity } from "./chat-store";

export async function getStoredIdentity(userId: string): Promise<StoredIdentity | null> {
  return idbGetIdentity(userId);
}

export async function createAndPublishIdentity(userId: string): Promise<{ phrase: string; identity: StoredIdentity }> {
  const phrase = await makeMnemonic();
  const keys = await generateIdentity();
  const backup = await encryptBackup(keys.privatePkcs8, phrase);
  const res = await fetch("/api/chat/identity", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ publicKey: keys.publicKey, ...backup }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Не удалось сохранить ключ");
  const identity = { userId, publicKey: keys.publicKey, privatePkcs8: keys.privatePkcs8 };
  await idbSetIdentity(identity);
  return { phrase, identity };
}

export async function restoreIdentity(userId: string, phrase: string): Promise<StoredIdentity> {
  const res = await fetch("/api/chat/identity");
  const data = await res.json().catch(() => ({}));
  const row = data.identity;
  if (!row?.encryptedBackup) throw new Error("На сервере нет запасного ключа — его создают при первом входе в чат");
  const privatePkcs8 = await decryptBackup(row, phrase.trim().toLowerCase());
  await importPrivate(privatePkcs8);
  const identity = { userId, publicKey: row.publicKey as string, privatePkcs8 };
  await idbSetIdentity(identity);
  return identity;
}

export async function replaceIdentity(userId: string): Promise<{ phrase: string; identity: StoredIdentity }> {
  const phrase = await makeMnemonic();
  const keys = await generateIdentity();
  const backup = await encryptBackup(keys.privatePkcs8, phrase);
  const res = await fetch("/api/chat/identity", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ publicKey: keys.publicKey, replace: true, ...backup }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Не удалось сменить ключ");
  const identity = { userId, publicKey: keys.publicKey, privatePkcs8: keys.privatePkcs8 };
  await idbSetIdentity(identity);
  return { phrase, identity };
}

export async function privateKeyOf(identity: StoredIdentity) {
  return importPrivate(identity.privatePkcs8);
}

export async function wrapsFor(
  chatKey: Uint8Array,
  people: { id: string; publicKey: string }[],
  gen: number,
): Promise<WrapBundle[]> {
  const out: WrapBundle[] = [];
  for (const p of people) {
    if (!p.publicKey) continue;
    out.push(await wrapChatKey(chatKey, p.publicKey, p.id, gen));
  }
  return out;
}

export async function chatKeyFromWraps(
  chatId: string,
  gen: number,
  wraps: { gen: number; ephPub: string; wrap: string; wrapIv: string }[],
  identity: StoredIdentity,
): Promise<Uint8Array | null> {
  const cached = await idbGetChatKey(chatId, gen);
  if (cached) return cached;
  const bundle = wraps.find((w) => w.gen === gen) || wraps[0];
  if (!bundle) return null;
  const priv = await privateKeyOf(identity);
  try {
    const key = await unwrapChatKey(bundle, priv);
    await idbSetChatKey(chatId, gen, key);
    return key;
  } catch {
    return null;
  }
}

export async function previewPayload(
  chatId: string,
  last: { keyGen: number; iv: string; ciphertext: string } | null,
  wraps: { gen: number; ephPub: string; wrap: string; wrapIv: string }[],
  identity: StoredIdentity | null,
): Promise<string> {
  if (!last || !identity) return "";
  const key = await chatKeyFromWraps(chatId, last.keyGen, wraps, identity);
  if (!key) return "Сообщение";
  try {
    const p = await decryptPayload(key, last.iv, last.ciphertext);
    return previewText(p);
  } catch {
    return "Сообщение";
  }
}

export function previewText(p: ChatPayload): string {
  if (p.t === "voice") return "Голосовое";
  if (p.t === "file") return p.files?.[0]?.name || "Файл";
  if (p.t === "system") {
    if (p.system?.kind === "create") return "Группа создана";
    if (p.system?.kind === "add") return "Добавлен участник";
    if (p.system?.kind === "remove") return "Участник убран";
    if (p.system?.kind === "leave") return "Кто-то вышел";
    if (p.system?.kind === "title") return "Название изменено";
    return "Служебное";
  }
  return (p.text || "").slice(0, 80);
}

export function formatLastSeen(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diff = Date.now() - d.getTime();
  if (diff < 3 * 60 * 1000) return "только что";
  return `был(а) ${d.toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`;
}
