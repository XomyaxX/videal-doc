"use client";

/** Общие клиентские помощники 2.1-a (без React-состояния). */
export async function api<T = Record<string, unknown>>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: init?.body instanceof FormData ? init?.headers : { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = new Error(String(json.error || `Ошибка ${res.status}`)) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return json as T;
}

/** 12 цветов участников от userId (бриф presence), контраст с белым текстом ≥ 4.5:1. */
const PALETTE = ["#d13438", "#2b7a3d", "#6741d9", "#c2410c", "#0b6e80", "#b0215a", "#4c5fd5", "#8a5a00", "#5a6b00", "#a12bb5", "#00707a", "#7a4f2a"];
export function colorFor(id: string | null | undefined) {
  let h = 0;
  for (const ch of id || "?") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function initialsOf(name: string) {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? "") + (p[1]?.[0] ?? "")).toUpperCase() || "?";
}

/** «15 мин», «1 ч», «вчера», «2 дня», дальше — дата (Омск). */
export function ago(iso: string, now = Date.now()) {
  const d = Math.max(0, now - new Date(iso).getTime());
  const m = Math.floor(d / 60000);
  if (m < 1) return "сейчас";
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} ч`;
  const days = Math.floor(h / 24);
  if (days === 1) return "вчера";
  if (days < 7) return `${days} ${days < 5 ? "дня" : "дней"}`;
  return new Date(iso).toLocaleDateString("ru-RU", { timeZone: "Asia/Omsk", day: "numeric", month: "short" });
}

export function fmtSize(n: number) {
  if (n >= 1048576) return `${(n / 1048576).toFixed(1).replace(".", ",")} МБ`;
  if (n >= 1024) return `${Math.round(n / 1024)} КБ`;
  return `${n} Б`;
}
