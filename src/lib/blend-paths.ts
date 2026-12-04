// Чистые функции путей .blend (без fs) — для связей, архива и тестов.
import path from "path";

export const UDIM_TOKENS: [string, string][] = [
  ["<UDIM>", "__VDUDIM__"],
  ["<UVTILE>", "__VDUVTILE__"],
];

// Мусор: ассеты/аддоны Blender, временные файлы, blenderkit-миниатюры и т.п. — не показываем и не считаем «вне Data».
const JUNK_RE =
  /appdata|copybuffer|program files|steamapps|steamlibrary|essentials_brushes|datafiles[/\\]assets|[\\/]temp[\\/]|[/\\]tmp[/\\]|blenderkit|^\/\/(?:assets|public)\.[a-z0-9-]+\.(?:com|org|net)[/\\]/i;

export function isJunkPath(raw: string) {
  const s = String(raw || "").trim();
  if (!s || s.startsWith("<")) return true;
  return JUNK_RE.test(s);
}

function resolveInside(raw: string) {
  const parts = raw
    .replace(/\\/g, "/")
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s && s !== ".");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") {
      if (!out.length) return "";
      out.pop();
      continue;
    }
    if (p.startsWith(".") || /[<>:"|?*\u0000]/.test(p)) return "";
    out.push(p);
  }
  return out.join("/");
}

export function dirOfRel(rel: string) {
  const s = rel.replace(/\\/g, "/");
  const i = s.lastIndexOf("/");
  return i >= 0 ? s.slice(0, i) : "";
}

function tokenize(s: string) {
  let out = s;
  for (const [a, b] of UDIM_TOKENS) out = out.split(a).join(b);
  return out;
}

export function untokenize(s: string) {
  let out = s;
  for (const [a, b] of UDIM_TOKENS) out = out.split(b).join(a);
  return out;
}

/** Путь из .blend → путь внутри Data ("" — вне Data или мусор). UDIM-токены сохраняются. */
export function toDataRel(raw: string, blendDir: string) {
  let s = tokenize(String(raw || "").replace(/\0/g, "").trim());
  if (!s || isJunkPath(s)) return "";
  s = s.replace(/\\/g, "/");
  const unc = s.match(/^\/\/[^/]+\/[dD]\/Data\/(.*)$/i);
  if (unc) s = unc[1];
  else if (/^\/\/[^/.]+\/[dD]\//i.test(s)) return "";
  else {
    const drive = s.match(/^[A-Za-z]:\/Data\/(.*)$/i);
    if (drive) s = drive[1];
    else if (/^[A-Za-z]:\//.test(s)) return "";
    else if (/^\/srv\/samba\/share\/Data\//i.test(s)) s = s.replace(/^\/srv\/samba\/share\/Data\//i, "");
    else if (/^\/+Data\//i.test(s)) s = s.replace(/^\/+Data\//i, "");
    else if (/^Data\//i.test(s)) s = s.slice(5);
    else if (s.startsWith("//")) {
      s = resolveInside(`${blendDir}/${s.slice(2)}`);
      if (!s) return "";
    } else if (s.startsWith("/")) return "";
  }
  s = s.replace(/^\/+/, "");
  if (!s || /^[A-Za-z]:/.test(s) || s.startsWith("//") || isJunkPath(s)) return "";
  if (/^data\//i.test(s)) s = s.slice(5);
  const clean = resolveInside(s);
  return clean ? untokenize(clean) : "";
}

/** Абсолютный путь ноутбука/диска или относительный, вышедший из Data. */
export function isOutsideCandidate(raw: string) {
  const s = String(raw || "").trim();
  return Boolean(s) && !isJunkPath(s);
}

export function tileName(token: string, n: number) {
  if (token === "<UVTILE>") return `u${((n - 1001) % 10) + 1}_v${Math.floor((n - 1001) / 10) + 1}`;
  return String(n);
}

/** UDIM: шаблон пути + номера тайлов → список путей. Без токена — заменяем «1001» в имени. */
export function expandTiles(pattern: string, tiles: number[]) {
  const nums = tiles.length ? tiles : [1001];
  for (const [tok] of UDIM_TOKENS) {
    if (pattern.includes(tok)) return nums.map((n) => pattern.split(tok).join(tileName(tok, n)));
  }
  const m = /^(.*\D)(1\d{3})(\D[^/]*)$/.exec(pattern);
  if (m) return nums.map((n) => `${m[1]}${n}${m[3]}`);
  return [pattern];
}

/** Секвенция: «name_0001.png» → матчер соседних кадров (то же начало, цифры, то же окончание). */
export function sequenceMatcher(fileName: string) {
  const m = /^(.*?)(\d+)(\.[^.]+)$/.exec(fileName);
  if (!m) return null;
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^${esc(m[1])}\\d{${Math.max(1, m[2].length)},}${esc(m[3])}$`, "i");
  return (name: string) => re.test(name);
}

/** Относительный путь для .blend внутри архива (структура архива = структура Data). */
export function portableRel(fromBlendRel: string, targetRel: string) {
  const fromDir = dirOfRel(fromBlendRel) || ".";
  const rel = path.posix.relative(fromDir, targetRel.replace(/\\/g, "/"));
  if (!rel || path.posix.isAbsolute(rel)) return "";
  return `//${rel}`;
}

/** Путь в .blend уже указывает на targetRel относительно этого .blend (разделители не важны). */
export function alreadyPortable(raw: string, fromBlendRel: string, targetRel: string) {
  const s = String(raw || "");
  if (!s.startsWith("//")) return false;
  const got = resolveInside(`${dirOfRel(fromBlendRel)}/${tokenize(s.slice(2))}`);
  return Boolean(got) && untokenize(got).toLowerCase() === targetRel.toLowerCase();
}

export type DepType = "libraries" | "images" | "sounds" | "movieclips" | "cache_files" | "volumes" | "fonts" | "cache_dir";

const IMG = new Set([".png", ".jpg", ".jpeg", ".tif", ".tiff", ".exr", ".hdr", ".hdri", ".tga", ".psd", ".webp", ".bmp", ".dds", ".tx"]);
const SND = new Set([".wav", ".ogg", ".mp3", ".flac", ".aac", ".m4a"]);
const MOV = new Set([".mp4", ".mov", ".avi", ".mkv", ".webm"]);

export function depTypeOfName(name: string): DepType {
  const ext = path.extname(name).toLowerCase();
  if (ext === ".blend") return "libraries";
  if (IMG.has(ext)) return "images";
  if (SND.has(ext)) return "sounds";
  if (MOV.has(ext)) return "movieclips";
  if (ext === ".vdb") return "volumes";
  return "cache_files";
}
