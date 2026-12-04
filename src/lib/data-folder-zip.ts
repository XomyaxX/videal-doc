import { lstat, readdir, realpath, stat } from "fs/promises";
import path from "path";
import { PassThrough, Readable } from "stream";
import { NextResponse } from "next/server";
import { assertInside } from "./files";
import { resolveData } from "./share-data";

const MB = 1024 * 1024;

export function folderZipMaxBytes() {
  const mb = Number(process.env.VD_DATA_ZIP_MAX_MB || "");
  return (Number.isFinite(mb) && mb > 0 ? mb : 1024) * MB;
}

export const FOLDER_ZIP_MAX_FILES = 20000;

export class FolderZipError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export type FolderZipPlan = {
  name: string;
  root: string;
  files: { abs: string; name: string; size: number }[];
  dirs: string[];
  bytes: number;
};

export function safeZipName(name: string) {
  const s = name
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 120);
  return `${s || "folder"}.zip`;
}

/** Walks a /data folder (skips dot-names, symlinks out of root), enforces limits. */
export async function planFolderZip(rel: string): Promise<FolderZipPlan> {
  let r: Awaited<ReturnType<typeof resolveData>>;
  try {
    r = await resolveData(rel, { exist: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "Некорректный путь") throw new FolderZipError(msg, 400);
    throw new FolderZipError("Нет папки", 404);
  }
  if (!r.rel) throw new FolderZipError("Выберите папку внутри Data", 400);
  const st = await stat(/* turbopackIgnore: true */ r.abs);
  if (!st.isDirectory()) throw new FolderZipError("Это не папка", 400);
  const max = folderZipMaxBytes();
  const plan: FolderZipPlan = { name: path.basename(r.abs), root: r.abs, files: [], dirs: [], bytes: 0 };
  const walk = async (absDir: string, prefix: string) => {
    const rows = await readdir(/* turbopackIgnore: true */ absDir, { withFileTypes: true });
    let any = false;
    for (const row of rows) {
      if (row.name.startsWith(".")) continue;
      const abs = path.join(/* turbopackIgnore: true */ absDir, row.name);
      const zname = prefix ? `${prefix}/${row.name}` : row.name;
      let real = abs;
      const ls = await lstat(/* turbopackIgnore: true */ abs).catch(() => null);
      if (!ls) continue;
      if (ls.isSymbolicLink()) {
        try {
          real = assertInside(r.root, await realpath(/* turbopackIgnore: true */ abs));
        } catch {
          continue;
        }
      }
      const s = ls.isSymbolicLink() ? await stat(/* turbopackIgnore: true */ real).catch(() => null) : ls;
      if (!s) continue;
      any = true;
      if (s.isDirectory()) {
        if (ls.isSymbolicLink()) continue; // no loops
        await walk(real, zname);
      } else if (s.isFile()) {
        plan.bytes += s.size;
        plan.files.push({ abs: real, name: zname, size: s.size });
        if (plan.bytes > max) {
          throw new FolderZipError(`Слишком большой объём: больше ${Math.round(max / MB)} МБ. Скачайте подпапки по отдельности.`, 413);
        }
        if (plan.files.length > FOLDER_ZIP_MAX_FILES) {
          throw new FolderZipError(`Слишком много файлов: больше ${FOLDER_ZIP_MAX_FILES}. Скачайте подпапки по отдельности.`, 413);
        }
      }
    }
    if (!any && prefix) plan.dirs.push(prefix);
  };
  await walk(r.abs, "");
  return plan;
}

type ZipBuilder = {
  abort: () => void;
  finalize: () => Promise<void> | void;
  pipe: (s: NodeJS.WritableStream) => unknown;
  on: (ev: string, fn: (err: Error) => void) => unknown;
  file: (abs: string, opts: { name: string; store?: boolean }) => unknown;
  append: (data: string | Buffer | null, opts: { name: string }) => unknown;
};

const STORED = /\.(zip|7z|rar|gz|mp4|mov|mkv|webm|jpe?g|png|webp|exr|mp3|m4a|glb)$/i;

/** Streams the zip directly to the response: no temp files. */
export async function folderZipResponse(plan: FolderZipPlan, signal?: AbortSignal) {
  const archiver = (await import("archiver")).default;
  const zip = archiver("zip", { zlib: { level: 1 } }) as unknown as ZipBuilder;
  const out = new PassThrough();
  zip.on("error", (err) => out.destroy(err));
  zip.on("warning", () => {});
  zip.pipe(out);
  signal?.addEventListener("abort", () => {
    try {
      zip.abort();
    } catch {}
    out.destroy();
  });
  for (const d of plan.dirs) zip.append(null, { name: `${d}/` });
  for (const f of plan.files) zip.file(f.abs, { name: f.name, store: STORED.test(f.name) });
  void zip.finalize();
  return new NextResponse(Readable.toWeb(out) as unknown as ReadableStream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(safeZipName(plan.name))}`,
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
      "X-Zip-Files": String(plan.files.length),
      "X-Zip-Source-Bytes": String(plan.bytes),
    },
  });
}
