import { createHash } from "crypto";
import { createReadStream } from "fs";
import { mkdir, open, readdir, readFile, stat, writeFile } from "fs/promises";
import { spawn } from "child_process";
import path from "path";
import { Readable } from "stream";
import { createGunzip } from "zlib";
import { fileRoot } from "./files";
import { dataPageHref, dataViewHref } from "./share-data-href";
import { extOf, resolveData } from "./share-data";
import { blendDepsViaBlender, blenderAvailable, type BlendDepRow } from "./blend-deps";
import {
  depTypeOfName,
  dirOfRel,
  expandTiles,
  isJunkPath,
  sequenceMatcher,
  toDataRel,
} from "./blend-paths";
import type { BlendLink, BlendLinkKind, BlendLinksInfo, BlendNote } from "./blend-links-types";

export type { BlendLink, BlendLinkKind, BlendLinksInfo, BlendNote } from "./blend-links-types";
export { toDataRel } from "./blend-paths";

const SCAN_MS = 90_000;
const MAX_PATHS = 2000;
const MAX_DEPTH = 8;
const MAX_BLENDS = 300;
const MAX_SEQ = 20_000;
const MARK_START = "<!-- videal-links:start -->";
const MARK_END = "<!-- videal-links:end -->";
const EXTS = "blend|exr|png|jpg|jpeg|tif|tiff|hdr|hdri|abc|usd|usdc|usdz|vdb|mp4|wav|ogg|mp3|flac|psd|tga|mov|webp|bmp";
const PATH_RE = new RegExp(
  String.raw`(?:\\\\[^\x00-\x1f"]{6,420}|[A-Za-z]:\\[^\x00-\x1f"]{6,420}|[A-Za-z]:/[^\x00-\x1f"]{6,420}|//[^\x00-\x1f"]{3,420}|(?:^|[\s\x00])Data[\\/][^\x00-\x1f"]{3,420})\.(?:${EXTS})(?![A-Za-z0-9])`,
  "gi",
);
const DEPS_VERSION = 2;

type DepsCache = {
  v: number;
  rel: string;
  size: number;
  mtimeMs: number;
  scannedAt: string;
  engine: "blender" | "regex";
  app?: string;
  version?: number[];
  error?: string;
  rows: BlendDepRow[];
};

export function isBlendName(name: string) {
  return /\.blend$/i.test(name || "");
}

function cacheDir() {
  return path.join(/* turbopackIgnore: true */ fileRoot(), "blend-links");
}

function depsCacheAbs(rel: string) {
  const id = createHash("sha1").update(rel).digest("hex");
  return path.join(/* turbopackIgnore: true */ cacheDir(), `deps-v${DEPS_VERSION}-${id}.json`);
}

function kindOfDep(type: string): BlendLinkKind {
  if (type === "libraries") return "library";
  if (type === "images") return "image";
  if (type === "cache_dir") return "dir";
  return "file";
}

function sidecarRels(rel: string) {
  const name = rel.split("/").pop() || rel;
  const parent = dirOfRel(rel);
  const rows = [`${rel}.md`];
  if (/\.blend$/i.test(name)) {
    const stem = name.replace(/\.blend$/i, "");
    rows.push(parent ? `${parent}/${stem}.md` : `${stem}.md`);
  }
  return [...new Set(rows)];
}

function splitSidecar(text: string) {
  const start = text.indexOf(MARK_START);
  const end = text.indexOf(MARK_END);
  if (start >= 0 && end > start) {
    const notes = `${text.slice(0, start).trim()}\n${text.slice(end + MARK_END.length).trim()}`.trim();
    return { notes };
  }
  return { notes: text.trim() };
}

async function readHead(abs: string, n: number) {
  const fh = await open(/* turbopackIgnore: true */ abs, "r");
  try {
    const buf = Buffer.alloc(n);
    const { bytesRead } = await fh.read(buf, 0, n, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

export async function isZstdBlend(abs: string) {
  const head = await readHead(abs, 4);
  return head.length >= 4 && head[0] === 0x28 && head[1] === 0xb5 && head[2] === 0x2f && head[3] === 0xfd;
}

function collectPaths(chunk: string, found: string[], seen: Set<string>) {
  PATH_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PATH_RE.exec(chunk))) {
    const s = m[0].replace(/^[\s\x00]+/, "").replace(/\0/g, "").trim();
    if (s.length < 8 || s.length > 420 || s.includes("\uFFFD")) continue;
    if (seen.has(s) || isJunkPath(s)) continue;
    seen.add(s);
    found.push(s);
    if (found.length >= MAX_PATHS) break;
  }
}

function scanReadable(stream: Readable, timeoutMs: number, child?: { kill: (sig?: NodeJS.Signals) => void }) {
  return new Promise<string[]>((resolve, reject) => {
    const found: string[] = [];
    const seen = new Set<string>();
    let carry = "";
    let done = false;
    const timer = setTimeout(() => {
      finish(new Error("Разбор .blend слишком долгий"));
      child?.kill("SIGKILL");
      stream.destroy();
    }, timeoutMs);
    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(found);
    };
    stream.on("data", (buf: Buffer) => {
      const text = carry + buf.toString("utf8");
      collectPaths(text, found, seen);
      carry = text.slice(-800);
      if (found.length >= MAX_PATHS) {
        stream.destroy();
        finish();
      }
    });
    stream.on("end", () => finish());
    stream.on("error", (e) => finish(e));
  });
}

/** Запасной путь (Blender недоступен/упал): строки путей из байтов файла. */
async function scanBlendFileRegex(abs: string) {
  if (await isZstdBlend(abs)) {
    const child = spawn("zstd", ["-d", "-c", abs], { stdio: ["ignore", "pipe", "pipe"] });
    child.on("error", (e) => child.stdout?.destroy(e));
    try {
      if (!child.stdout) throw new Error("zstd не отдал поток");
      return await scanReadable(child.stdout, SCAN_MS, child);
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }
  }
  const head = await readHead(abs, 2);
  if (head.length >= 2 && head[0] === 0x1f && head[1] === 0x8b) {
    return await scanReadable(createReadStream(/* turbopackIgnore: true */ abs).pipe(createGunzip()), SCAN_MS);
  }
  return await scanReadable(createReadStream(/* turbopackIgnore: true */ abs), SCAN_MS);
}

async function readDepsCache(rel: string, size: number, mtimeMs: number): Promise<DepsCache | null> {
  try {
    const raw = JSON.parse(await readFile(/* turbopackIgnore: true */ depsCacheAbs(rel), "utf8")) as DepsCache;
    if (raw && raw.v === DEPS_VERSION && raw.rel === rel && raw.size === size && raw.mtimeMs === mtimeMs && Array.isArray(raw.rows)) {
      return raw;
    }
  } catch {
    return null;
  }
  return null;
}

async function writeDepsCache(row: DepsCache) {
  await mkdir(/* turbopackIgnore: true */ cacheDir(), { recursive: true });
  await writeFile(/* turbopackIgnore: true */ depsCacheAbs(row.rel), JSON.stringify(row), "utf8");
}

/** Пути одного .blend: Blender (bpy) → кэш по size+mtime; при ошибке — поиск строк. peek — только из кэша. */
async function depsFor(rel: string, abs: string, opts: { refresh?: boolean; peek?: boolean }): Promise<DepsCache | null> {
  const st = await stat(/* turbopackIgnore: true */ abs);
  if (!opts.refresh) {
    const cached = await readDepsCache(rel, st.size, st.mtimeMs);
    if (cached) return cached;
  }
  if (opts.peek) return null;
  const base = { v: DEPS_VERSION, rel, size: st.size, mtimeMs: st.mtimeMs, scannedAt: new Date().toISOString() };
  let row: DepsCache;
  let blenderError = "";
  if (await blenderAvailable()) {
    try {
      const res = await blendDepsViaBlender(abs);
      row = { ...base, engine: "blender", app: res.app, version: res.version, rows: res.rows };
      await writeDepsCache(row).catch(() => {});
      return row;
    } catch (e) {
      blenderError = e instanceof Error ? e.message : String(e);
    }
  }
  const raws = await scanBlendFileRegex(abs);
  row = {
    ...base,
    engine: "regex",
    error: blenderError || undefined,
    rows: raws.map((r) => ({ type: depTypeOfName(r), name: "", filepath: r })),
  };
  await writeDepsCache(row).catch(() => {});
  return row;
}

export type GraphFile = { rel: string; abs: string; size: number };
export type GraphEdit = { type: string; name: string; from: string; target: string };
export type GraphBlend = { rel: string; abs: string; engine: "blender" | "regex"; edits: GraphEdit[]; version?: number[] };

export type LinkGraph = {
  root: string;
  scannedAt: string;
  links: BlendLink[];
  /** Все существующие файлы для архива (без главного), с развёрнутыми UDIM/секвенциями. */
  files: Map<string, GraphFile>;
  blends: Map<string, GraphBlend>;
  engines: Set<"blender" | "regex">;
};

async function statRel(rel: string) {
  try {
    const { abs } = await resolveData(rel, { exist: true });
    const st = await stat(/* turbopackIgnore: true */ abs);
    return { abs, size: st.size, isDir: st.isDirectory() };
  } catch {
    return null;
  }
}

async function expandRow(row: BlendDepRow, target: string): Promise<string[]> {
  if (row.type === "images" && row.source === "TILED") return expandTiles(target, row.tiles || []);
  if (row.source === "SEQUENCE" || row.sequence) {
    const dir = dirOfRel(target);
    const name = target.slice(dir ? dir.length + 1 : 0);
    const match = sequenceMatcher(name);
    if (!match) return [target];
    try {
      const { abs } = await resolveData(dir, { exist: true });
      const names = (await readdir(/* turbopackIgnore: true */ abs)).filter(match).sort().slice(0, MAX_SEQ);
      if (!names.length) return [target];
      return names.map((n) => (dir ? `${dir}/${n}` : n));
    } catch {
      return [target];
    }
  }
  return [target];
}

/** Связи рекурсивно: главный .blend → его библиотеки → их текстуры/библиотеки… (защита от циклов, глубина ≤ 8). */
export async function collectLinkGraph(rootRel: string, opts?: { refresh?: boolean; peek?: boolean }): Promise<LinkGraph | null> {
  const rootStat = await statRel(rootRel);
  if (!rootStat || rootStat.isDir) throw new Error("Файл не найден");
  const graph: LinkGraph = {
    root: rootRel,
    scannedAt: "",
    links: [],
    files: new Map(),
    blends: new Map(),
    engines: new Set(),
  };
  const byKey = new Map<string, BlendLink>();
  const visited = new Set<string>([rootStat.abs]);
  const queue: { rel: string; abs: string; depth: number }[] = [{ rel: rootRel, abs: rootStat.abs, depth: 0 }];
  while (queue.length) {
    const cur = queue.shift()!;
    if (graph.blends.size >= MAX_BLENDS) break;
    const deps = await depsFor(cur.rel, cur.abs, {
      refresh: Boolean(opts?.refresh) && cur.rel === rootRel,
      peek: opts?.peek,
    });
    if (!deps) return null;
    graph.engines.add(deps.engine);
    if (!graph.scannedAt || deps.scannedAt < graph.scannedAt) graph.scannedAt = deps.scannedAt;
    const blend: GraphBlend = { rel: cur.rel, abs: cur.abs, engine: deps.engine, edits: [], version: deps.version };
    graph.blends.set(cur.rel, blend);
    const via = cur.rel === rootRel ? "" : cur.rel;
    const blendDir = dirOfRel(cur.rel);
    for (const row of deps.rows) {
      if (row.packed) continue;
      const raw = String(row.filepath || "");
      if (!raw || isJunkPath(raw)) continue;
      if (row.type === "fonts" && /^<|bfont/i.test(raw)) continue;
      const kind = kindOfDep(row.type);
      const target = toDataRel(raw, blendDir);
      if (!target) {
        const key = `out:${raw}`;
        if (!byKey.has(key)) {
          byKey.set(key, {
            rel: raw,
            name: raw.replace(/\\/g, "/").split("/").pop() || raw,
            kind,
            exists: false,
            size: 0,
            via,
            raw,
            outside: true,
          });
        }
        continue;
      }
      if (target === cur.rel || target === rootRel) continue;
      if (deps.engine === "blender" && row.name) blend.edits.push({ type: row.type, name: row.name, from: raw, target });
      const key = `in:${target}`;
      if (byKey.has(key)) continue;
      const parts = kind === "dir" ? [target] : await expandRow(row, target);
      let size = 0;
      let found = 0;
      let firstAbs = "";
      for (const p of parts) {
        const st = await statRel(p);
        if (!st) continue;
        if (kind === "dir") {
          if (!st.isDir) continue;
          found += 1;
          firstAbs = st.abs;
          continue;
        }
        if (st.isDir) continue;
        found += 1;
        size += st.size;
        if (!firstAbs) firstAbs = st.abs;
        if (p !== rootRel) graph.files.set(p, { rel: p, abs: st.abs, size: st.size });
      }
      byKey.set(key, {
        rel: target,
        name: target.split("/").pop() || target,
        kind,
        exists: found > 0,
        size,
        via,
        raw,
        seq: parts.length > 1 ? found : undefined,
        seqWanted: parts.length > 1 ? parts.length : undefined,
      });
      if (kind === "library" && found && firstAbs && !visited.has(firstAbs) && cur.depth < MAX_DEPTH) {
        visited.add(firstAbs);
        queue.push({ rel: target, abs: firstAbs, depth: cur.depth + 1 });
      }
    }
  }
  graph.links = sortLinks([...byKey.values()]);
  return graph;
}

function sortLinks(rows: BlendLink[]) {
  const rank: Record<BlendLinkKind, number> = { library: 0, image: 1, file: 2, dir: 3, note: 4 };
  return rows.sort((a, b) => {
    if (Boolean(a.outside) !== Boolean(b.outside)) return a.outside ? 1 : -1;
    if (a.exists !== b.exists) return a.exists ? -1 : 1;
    const d = rank[a.kind] - rank[b.kind];
    if (d) return d;
    if (Boolean(a.via) !== Boolean(b.via)) return a.via ? 1 : -1;
    return a.rel.localeCompare(b.rel, "ru");
  });
}

export async function readBlendNotes(rel: string): Promise<BlendNote[]> {
  const notes: BlendNote[] = [];
  const seen = new Set<string>();
  for (const side of sidecarRels(rel)) {
    if (seen.has(side)) continue;
    seen.add(side);
    try {
      const { abs } = await resolveData(side, { exist: true });
      const st = await stat(/* turbopackIgnore: true */ abs);
      if (st.isDirectory() || st.size > 400_000) continue;
      const text = await readFile(/* turbopackIgnore: true */ abs, "utf8");
      const { notes: body } = splitSidecar(text);
      if (!body) continue;
      notes.push({ rel: side, name: side.split("/").pop() || side, text: body.slice(0, 20_000) });
    } catch {
      continue;
    }
  }
  return notes;
}

function sidecarBody(rel: string, links: BlendLink[]) {
  const name = rel.split("/").pop() || rel;
  const groups: { title: string; test: (l: BlendLink) => boolean }[] = [
    { title: "Link / Append", test: (l) => !l.outside && l.kind === "library" },
    { title: "Текстуры и файлы", test: (l) => !l.outside && (l.kind === "image" || l.kind === "file") },
    { title: "Папки кэша", test: (l) => !l.outside && l.kind === "dir" },
    { title: "Вне папки Data", test: (l) => Boolean(l.outside) },
  ];
  const lines = [
    MARK_START,
    `# ${name}`,
    "",
    "Связанные файлы из Link / Append (включая текстуры ригов и локаций). Скачать пакетом: с сайта, кнопка «Скачать всё связанное».",
    "",
  ];
  for (const g of groups) {
    const rows = links.filter(g.test);
    if (!rows.length) continue;
    lines.push(`## ${g.title}`, "");
    for (const l of rows) {
      const via = l.via ? ` — через ${l.via.split("/").pop()}` : "";
      if (l.outside) {
        lines.push(`- \`${l.rel}\`${via}`);
        continue;
      }
      const href = l.kind === "dir" ? dataPageHref(l.rel) : dataViewHref(l.rel);
      const mark = l.exists ? "" : " *(нет на диске)*";
      lines.push(`- [${l.rel}](${href})${mark}${via}`);
    }
    lines.push("");
  }
  lines.push(MARK_END, "");
  return lines.join("\n");
}

async function writeSidecarMd(rel: string, links: BlendLink[]) {
  const side = `${rel}.md`;
  const dest = await resolveData(side);
  let prev = "";
  try {
    prev = await readFile(/* turbopackIgnore: true */ dest.abs, "utf8");
  } catch {
    prev = "";
  }
  const { notes } = splitSidecar(prev);
  const body = sidecarBody(rel, links);
  const next = notes ? `${body}\n${notes}\n` : body;
  if (next === prev) return side;
  await mkdir(/* turbopackIgnore: true */ path.dirname(dest.abs), { recursive: true });
  await writeFile(/* turbopackIgnore: true */ dest.abs, next, "utf8");
  return side;
}

async function sidecarFiles(rel: string): Promise<GraphFile[]> {
  const out: GraphFile[] = [];
  for (const side of sidecarRels(rel)) {
    const st = await statRel(side);
    if (st && !st.isDir) out.push({ rel: side, abs: st.abs, size: st.size });
  }
  return out;
}

/** План архива: главный файл + описания + все существующие связанные (рекурсивно). Без лимитов по числу/размеру. */
export async function zipPlanFromGraph(graph: LinkGraph) {
  const root = await statRel(graph.root);
  if (!root || root.isDir) throw new Error("Файл не найден");
  const files: GraphFile[] = [{ rel: graph.root, abs: root.abs, size: root.size }];
  const seen = new Set<string>([graph.root]);
  for (const f of [...(await sidecarFiles(graph.root)), ...graph.files.values()]) {
    if (seen.has(f.rel)) continue;
    seen.add(f.rel);
    files.push(f);
  }
  const bytes = files.reduce((s, f) => s + f.size, 0);
  return { files, bytes, related: files.length - 1 };
}

function engineOf(graph: LinkGraph): BlendLinksInfo["engine"] {
  if (graph.engines.size > 1) return "mixed";
  return graph.engines.has("regex") ? "regex" : "blender";
}

async function infoFromGraph(graph: LinkGraph, writeSidecar: boolean): Promise<BlendLinksInfo> {
  const links = graph.links;
  if (writeSidecar) {
    try {
      await writeSidecarMd(graph.root, links);
    } catch {
      /* share may be read-only */
    }
  }
  const notes = await readBlendNotes(graph.root);
  const plan = await zipPlanFromGraph(graph);
  return {
    rel: graph.root,
    scannedAt: graph.scannedAt,
    links,
    notes,
    zipCount: plan.files.length,
    zipRelated: plan.related,
    zipBytes: plan.bytes,
    zipCapped: false,
    zipMain: true,
    engine: engineOf(graph),
    blends: graph.blends.size,
  };
}

export async function peekBlendLinks(rel: string): Promise<BlendLinksInfo | null> {
  try {
    const graph = await collectLinkGraph(rel, { peek: true });
    if (!graph) return null;
    return await infoFromGraph(graph, false);
  } catch {
    return null;
  }
}

const inflight = new Map<string, Promise<BlendLinksInfo>>();

export async function loadBlendLinks(rel: string, opts?: { refresh?: boolean; writeSidecar?: boolean }): Promise<BlendLinksInfo> {
  const { abs } = await resolveData(rel, { exist: true });
  const st = await stat(/* turbopackIgnore: true */ abs);
  if (st.isDirectory()) throw new Error("Это папка");
  const name = rel.split("/").pop() || rel;
  if (!isBlendName(name)) {
    const notes = await readBlendNotes(rel);
    return { rel, scannedAt: new Date().toISOString(), links: [], notes };
  }
  const pending = inflight.get(rel);
  if (pending) return pending;
  const job = (async () => {
    const graph = await collectLinkGraph(rel, { refresh: opts?.refresh });
    if (!graph) throw new Error("Не удалось прочитать связи");
    return await infoFromGraph(graph, Boolean(opts?.refresh && opts?.writeSidecar));
  })();
  inflight.set(rel, job);
  try {
    return await job;
  } finally {
    if (inflight.get(rel) === job) inflight.delete(rel);
  }
}

/** Для фонового запроса: уже идущее чтение связей этого файла. */
export function blendLinksInflight(rel: string) {
  return inflight.get(rel) || null;
}

export async function planRelatedZip(rel: string) {
  const graph = await collectLinkGraph(rel, {});
  if (!graph) throw new Error("Не удалось прочитать связи");
  const plan = await zipPlanFromGraph(graph);
  if (!plan.files.length) throw new Error("Нечего архивировать");
  return {
    graph,
    files: plan.files,
    capped: false,
    bytes: plan.bytes,
    name: (rel.split("/").pop() || "blend").replace(/\.blend$/i, "") + "-связанное",
  };
}

export { extOf };
