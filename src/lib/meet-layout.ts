/** Чистые функции интерфейса созвона: сетка плиток, https-адрес, инициалы, таймер. Без DOM — удобно тестировать. */

export type GridLayout = { cols: number; rows: number; tileW: number; tileH: number };

/**
 * Подбирает число колонок так, чтобы n плиток с соотношением aspect (по умолчанию 16:9)
 * поместились в area w×h с зазором gap и были как можно крупнее (как в Meet/Zoom).
 */
export function gridLayout(n: number, w: number, h: number, opts: { aspect?: number; gap?: number } = {}): GridLayout {
  const aspect = opts.aspect && opts.aspect > 0 ? opts.aspect : 16 / 9;
  const gap = Math.max(0, opts.gap ?? 8);
  const count = Math.max(1, Math.floor(n) || 1);
  if (!(w > 0) || !(h > 0)) return { cols: 1, rows: count, tileW: 0, tileH: 0 };
  let best: GridLayout = { cols: 1, rows: count, tileW: 0, tileH: 0 };
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const cellW = (w - gap * (cols - 1)) / cols;
    const cellH = (h - gap * (rows - 1)) / rows;
    if (cellW <= 0 || cellH <= 0) continue;
    const tileW = Math.min(cellW, cellH * aspect);
    const tileH = tileW / aspect;
    if (tileW > best.tileW + 0.5) best = { cols, rows, tileW: Math.floor(tileW), tileH: Math.floor(tileH) };
  }
  return best;
}

export type CrmUrls = { publicUrl?: string; lanUrl?: string };

function originOf(raw: string | undefined): URL | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

/**
 * Куда вести со страницы, открытой не по https (П.6 SEO):
 * открыто по LAN-адресу (хост CRM_LAN_URL, напр. http://192.168.1.51) → CRM_LAN_URL;
 * по любому другому имени → CRM_PUBLIC_URL. Путь, query и hash сохраняются.
 * Если нужный адрес не задан — просто меняем схему на https. Уже https → null.
 */
export function crmHttpsUrl(href: string, urls: CrmUrls = {}): string | null {
  let cur: URL;
  try {
    cur = new URL(href);
  } catch {
    return null;
  }
  if (cur.protocol !== "http:") return null;
  const lan = originOf(urls.lanUrl);
  const pub = originOf(urls.publicUrl);
  const isLan = Boolean(lan && cur.hostname === lan.hostname);
  const target = isLan ? lan : pub;
  if (!target) {
    cur.protocol = "https:";
    return cur.toString();
  }
  const out = new URL(cur.pathname + cur.search + cur.hash, target.origin);
  return out.toString();
}

/** Инициалы для плитки без видео: «Иванов Пётр Сергеевич» → «ИП», «Пётр» → «П». */
export function nameInitials(name: string): string {
  const parts = String(name || "")
    .replace(/\(.*?\)/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "?";
  const a = parts[0][0] || "";
  const b = parts.length > 1 ? parts[1][0] || "" : "";
  return (a + b).toUpperCase() || "?";
}

/** Таймер звонка: 65 с → «01:05», 3725 с → «1:02:05». */
export function formatCallTime(ms: number): string {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Кто говорит: уровни 0…100 → id с уровнем выше порога, самый громкий первым. */
export function pickSpeakers(levels: Record<string, number>, threshold = 12): string[] {
  return Object.entries(levels)
    .filter(([, v]) => Number(v) >= threshold)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
}

/** Широковещательное UI-состояние созвона поверх сигналинга (kind "state"). */
export type MeetUiState = { rec?: boolean; hand?: boolean; react?: string };

export const MEET_REACTIONS = ["👍", "👏", "😂", "❤️", "🎉", "🤔"] as const;

export function parseUiState(payload: unknown): MeetUiState | null {
  let raw = payload;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const out: MeetUiState = {};
  if (typeof o.rec === "boolean") out.rec = o.rec;
  if (typeof o.hand === "boolean") out.hand = o.hand;
  if (typeof o.react === "string" && (MEET_REACTIONS as readonly string[]).includes(o.react)) out.react = o.react;
  return Object.keys(out).length ? out : null;
}
