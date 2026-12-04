import "server-only";
import { createHash, randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertInside, fileRoot, readStoredFile } from "@/lib/files";
import { CanvasError } from "@/lib/canvas";
import { canDeleteFont, canUploadFont, type FontActor } from "./access";
import { readFontMeta } from "./meta";
import { planDuplicate } from "./plan";
import { FONT_CONTENT_TYPE, inspectFont, type FontFormat } from "./signature";
import type { FontStyleName, OrgFontDto } from "./types";

export async function listOrgFonts(actor: FontActor, canEdit: boolean) {
  const rows = await prisma.canvasFont.findMany({ where: { deletedAt: null }, orderBy: [{ family: "asc" }, { weight: "asc" }] });
  return {
    canUpload: canUploadFont({ canEdit, superadmin: actor.superadmin }),
    fonts: rows.map((row) => toDto(row, actor)),
  };
}

export async function uploadOrgFont(actor: FontActor, canEdit: boolean, bytes: Buffer, originalName: string) {
  if (!canUploadFont({ canEdit, superadmin: actor.superadmin })) throw new CanvasError(403, "Загружать шрифты могут редакторы");
  const inspected = inspectFont(bytes);
  if (!inspected.ok) throw new CanvasError(inspected.status, inspected.error);
  let meta;
  try {
    meta = readFontMeta(bytes);
  } catch {
    throw new CanvasError(400, "Файл шрифта повреждён");
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const existing = await prisma.canvasFont.findMany({ where: { sha256 } });
  const plan = planDuplicate(existing);
  if (plan.action === "reuse" || plan.action === "restore") {
    const row =
      plan.action === "reuse"
        ? existing.find((r) => r.id === plan.id)!
        : await prisma.canvasFont.update({ where: { id: plan.id }, data: { deletedAt: null } });
    return { reused: true, font: toDto(row, actor) };
  }
  const stored = await writeFontBytes(bytes, inspected.format, originalName, actor.id, sha256);
  try {
    const row = await prisma.canvasFont.create({
      data: {
        family: meta.family,
        style: meta.style,
        weight: meta.weight,
        format: inspected.format,
        storedFileId: stored.id,
        sha256,
        size: bytes.length,
        postscript: meta.postscript,
        fullName: meta.fullName,
        category: meta.category,
        uploadedById: actor.id,
      },
    });
    return { reused: false, font: toDto(row, actor) };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const row = await prisma.canvasFont.findFirst({ where: { sha256, deletedAt: null } });
      if (row) return { reused: true, font: toDto(row, actor) };
    }
    throw error;
  }
}

export async function deleteOrgFont(actor: FontActor, id: string) {
  const row = await prisma.canvasFont.findUnique({ where: { id } });
  if (!row || row.deletedAt) throw new CanvasError(404, "Шрифт не найден");
  if (!canDeleteFont(actor, row.uploadedById)) throw new CanvasError(403, "Удалить шрифт может только загрузивший или суперадмин");
  await prisma.canvasFont.update({ where: { id }, data: { deletedAt: new Date() } });
}

export async function readOrgFontBytes(id: string) {
  const row = await prisma.canvasFont.findUnique({ where: { id } });
  if (!row || row.deletedAt) return null;
  const stored = await readStoredFile(row.storedFileId);
  if (!stored) return null;
  const format = row.format;
  return { format, buffer: stored.buffer, size: stored.buffer.length };
}

/** Свой писатель: sniffMime шрифты не принимает. Файл при ошибке записи строки не удаляем. */
async function writeFontBytes(bytes: Buffer, format: FontFormat, originalName: string, userId: string, sha256: string) {
  const id = randomUUID();
  const rel = path.posix.join("fonts", `${id}.${format}`);
  const root = fileRoot();
  await mkdir(path.join(root, "fonts"), { recursive: true });
  const abs = assertInside(root, path.join(root, rel));
  await writeFile(abs, bytes);
  return prisma.storedFile.create({
    data: {
      id,
      originalName: path.basename(originalName || `font.${format}`).replace(/[^\w.\- ()а-яА-ЯёЁ]+/g, "_").slice(0, 200) || `font.${format}`,
      mimeType: FONT_CONTENT_TYPE[format],
      size: BigInt(bytes.length),
      path: rel,
      sha256,
      createdById: userId,
    },
  });
}

function toDto(row: {
  id: string;
  family: string;
  style: string;
  weight: number;
  format: string;
  size: number;
  sha256: string;
  category: string;
  uploadedById: string;
  createdAt: Date;
}, actor: FontActor): OrgFontDto {
  const style: FontStyleName = row.style === "italic" ? "italic" : "normal";
  return {
    id: row.id,
    family: row.family,
    style,
    weight: row.weight,
    format: row.format,
    size: row.size,
    sha256: row.sha256,
    category: row.category,
    uploadedById: row.uploadedById,
    createdAt: row.createdAt.toISOString(),
    canDelete: canDeleteFont(actor, row.uploadedById),
  };
}
