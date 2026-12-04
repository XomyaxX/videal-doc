// «Скачать всё связанное» v2: перепривязка путей во ВСЕХ .blend архива через Blender (bpy), sha256 в манифесте,
// zip без сжатия (store, zip64 автоматически), временные файлы — только в tmp задания (FILE_ROOT на /srv).
import { createHash } from "crypto";
import { createReadStream } from "fs";
import { copyFile, mkdir, statfs } from "fs/promises";
import path from "path";
import { assertInside } from "./files";
import { isBlendName, isZstdBlend, type GraphFile, type LinkGraph } from "./blend-links";
import { remapViaBlender, type BlendEdit } from "./blend-deps";
import { alreadyPortable, portableRel } from "./blend-paths";
import { remapBlendFile, studioUnc, type BlendRemapEntry, type RelatedManifest } from "./blend-remap";

export type RelatedManifestV2 = RelatedManifest & {
  generator: "videal-links-v2";
  createdAt: string;
  blender?: string;
  hashes: Record<string, { server: string; archive: string; size: number }>;
  edits: Record<string, BlendEdit[]>;
  outside: { raw: string; via: string }[];
  missing: { rel: string; raw: string; via: string }[];
  warnings: string[];
};

type ZipSink = {
  file: (abs: string, opts: { name: string; store?: boolean }) => unknown;
  append: (data: string | Buffer, opts: { name: string }) => unknown;
};

export function sha256File(abs: string) {
  return new Promise<string>((resolve, reject) => {
    const h = createHash("sha256");
    const s = createReadStream(/* turbopackIgnore: true */ abs);
    s.on("data", (d) => h.update(d));
    s.on("error", reject);
    s.on("end", () => resolve(h.digest("hex")));
  });
}

export async function freeBytes(dir: string) {
  const st = await statfs(dir);
  return Number(st.bavail) * Number(st.bsize);
}

/** Сколько места нужно в tmp: копии изменяемых .blend + сам zip (store ≈ сумма файлов) + запас 1 ГБ. */
export function neededBytes(files: GraphFile[]) {
  const total = files.reduce((s, f) => s + f.size, 0);
  const blends = files.filter((f) => isBlendName(f.rel)).reduce((s, f) => s + f.size, 0);
  return total + blends * 2 + 1024 * 1024 * 1024;
}

/** Правки путей для одного .blend: только цели, которые лежат в архиве, и только если путь ещё не относительный к ним. */
export function editsForBlend(blendRel: string, graph: LinkGraph, packed: Set<string>): BlendEdit[] {
  const gb = graph.blends.get(blendRel);
  if (!gb || gb.engine !== "blender") return [];
  const present = new Set(graph.links.filter((l) => l.exists && !l.outside).map((l) => l.rel));
  const out: BlendEdit[] = [];
  const seen = new Set<string>();
  for (const e of gb.edits) {
    if (!packed.has(e.target) && !present.has(e.target)) continue;
    if (alreadyPortable(e.from, blendRel, e.target)) continue;
    const to = portableRel(blendRel, e.target);
    if (!to || to === e.from) continue;
    const key = `${e.type}\u0000${e.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ type: e.type, name: e.name, from: e.from, to });
  }
  return out;
}

export async function fillRelatedZipV2(
  archive: ZipSink,
  plan: { graph: LinkGraph; files: GraphFile[] },
  tmp: string,
  abortFlag?: { aborted: boolean },
  onProgress?: (info: { phase: "remap" | "hash"; index: number; total: number; hint?: string }) => void,
) {
  const { graph, files } = plan;
  const packed = new Set(files.map((f) => f.rel));
  const entryAbs = new Map<string, string>();
  const blends: BlendRemapEntry[] = [];
  const editsOut: Record<string, BlendEdit[]> = {};
  const warnings: string[] = [];
  let blenderApp = "";
  const blendFiles = files.filter((f) => isBlendName(f.rel));
  let i = 0;
  for (const f of blendFiles) {
    if (abortFlag?.aborted) throw new Error("Отменено");
    i += 1;
    onProgress?.({ phase: "remap", index: i, total: blendFiles.length, hint: f.rel.split("/").pop() });
    const gb = graph.blends.get(f.rel);
    const dest = assertInside(tmp, path.join(tmp, "b", ...f.rel.split("/")));
    if (gb && gb.engine === "blender") {
      const edits = editsForBlend(f.rel, graph, packed);
      if (!edits.length) continue;
      await mkdir(/* turbopackIgnore: true */ path.dirname(dest), { recursive: true });
      await copyFile(/* turbopackIgnore: true */ f.abs, dest);
      try {
        const res = await remapViaBlender(dest, edits, await isZstdBlend(f.abs), abortFlag);
        blenderApp = res.app || blenderApp;
        if (res.saved && res.applied.length) {
          entryAbs.set(f.rel, dest);
          editsOut[f.rel] = res.applied;
          blends.push({ rel: f.rel, replacements: res.applied.map((e) => ({ from: e.from, to: e.to, count: 1 })), skipped: edits.length - res.applied.length });
        }
      } catch (e) {
        if (abortFlag?.aborted) throw e;
        warnings.push(`${f.rel}: ${e instanceof Error ? e.message : String(e)}`);
      }
      continue;
    }
    // Blender недоступен для этого файла — прежняя бинарная замена (совместимо с текущим «Вернуть архив»).
    try {
      const mapped = await remapBlendFile({ srcAbs: f.abs, destAbs: dest, blendRel: f.rel, packedRels: [...packed], direction: "portable" });
      if (mapped.replacements.length) {
        entryAbs.set(f.rel, dest);
        blends.push({ rel: f.rel, replacements: mapped.replacements, skipped: mapped.skipped });
      }
    } catch (e) {
      warnings.push(`${f.rel}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const hashes: RelatedManifestV2["hashes"] = {};
  let n = 0;
  for (const f of files) {
    if (abortFlag?.aborted) throw new Error("Отменено");
    n += 1;
    onProgress?.({ phase: "hash", index: n, total: files.length });
    const src = entryAbs.get(f.rel) || f.abs;
    const server = await sha256File(f.abs);
    const arch = src === f.abs ? server : await sha256File(src);
    hashes[f.rel] = { server, archive: arch, size: f.size };
    archive.file(src, { name: f.rel, store: true });
  }
  const manifest: RelatedManifestV2 = {
    version: 1,
    root: graph.root,
    uncPrefix: studioUnc(""),
    files: files.map((f) => f.rel),
    blends,
    generator: "videal-links-v2",
    createdAt: new Date().toISOString(),
    blender: blenderApp || undefined,
    hashes,
    edits: editsOut,
    outside: graph.links.filter((l) => l.outside).map((l) => ({ raw: l.raw || l.rel, via: l.via || "" })),
    missing: graph.links.filter((l) => !l.outside && !l.exists).map((l) => ({ rel: l.rel, raw: l.raw || "", via: l.via || "" })),
    warnings,
  };
  archive.append(JSON.stringify(manifest, null, 2), { name: "vd-links.json" });
  return manifest;
}
