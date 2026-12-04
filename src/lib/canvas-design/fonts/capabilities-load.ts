import "server-only";
import { readFile } from "fs/promises";
import path from "path";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { builtinFamilies, loadBuiltinCatalog } from "./builtin";
import { bundledFaces } from "./bundled";
import { readFontCapabilities, unionCapabilities, type FontCapabilities } from "./capabilities";
import { matchFace } from "./faces";
import { canvasFontsRoot, fontsourceAbs } from "./io";
import { readOrgFontBytes } from "./service";

const cache = new Map<string, FontCapabilities | null>();

function missingTable(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2021" || error.code === "P2022");
}

/** Возможности начертания. null — файл не найден или не прочитан: панель гасит пункты. */
export async function capabilitiesFor(family: string, weight: number, italic: boolean): Promise<FontCapabilities | null> {
  const key = `${family.trim().toLowerCase()}/${Math.round(weight)}/${italic ? 1 : 0}`;
  if (cache.has(key)) return cache.get(key) ?? null;
  const buffers = await faceBuffers(family, weight, italic);
  const parts = buffers.map((buf) => readFontCapabilities(buf)).filter((item): item is FontCapabilities => item != null);
  const value = parts.length ? unionCapabilities(parts) : null;
  cache.set(key, value);
  return value;
}

async function faceBuffers(family: string, weight: number, italic: boolean): Promise<Uint8Array[]> {
  const org = await orgBuffers(family, weight, italic);
  if (org) return org;
  await loadBuiltinCatalog();
  const name = family.trim().toLowerCase();
  const builtin = builtinFamilies().find((fam) => fam.family.toLowerCase() === name);
  if (builtin) {
    const face = matchFace(builtin.faces, weight, italic);
    if (face) {
      const files = face.woff.length ? face.woff : face.files;
      const out: Uint8Array[] = [];
      for (const file of files) {
        try {
          out.push(await readFile(fontsourceAbs(builtin.slug, file.file)));
        } catch {
          /* один поднабор не валит остальные */
        }
      }
      if (out.length) return out;
    }
  }
  const bundled = bundledFaces().filter((face) => face.family.toLowerCase() === name);
  const matched = matchFace(bundled, weight, italic);
  if (!matched) return [];
  try {
    return [await readFile(path.join(canvasFontsRoot(), matched.ttfRel))];
  } catch {
    return [];
  }
}

async function orgBuffers(family: string, weight: number, italic: boolean): Promise<Uint8Array[] | null> {
  try {
    const rows = await prisma.canvasFont.findMany({
      where: { deletedAt: null },
      select: { id: true, family: true, style: true, weight: true },
    });
    const hits = rows.filter((row) => row.family.toLowerCase() === family.trim().toLowerCase());
    if (!hits.length) return null;
    const matched = matchFace(
      hits.map((row) => ({ ...row, style: (row.style === "italic" ? "italic" : "normal") as "italic" | "normal" })),
      weight,
      italic,
    );
    if (!matched) return [];
    const bytes = await readOrgFontBytes(matched.id);
    return bytes ? [new Uint8Array(bytes.buffer)] : [];
  } catch (error) {
    if (missingTable(error)) return null;
    throw error;
  }
}
