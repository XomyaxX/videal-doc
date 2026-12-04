import { mkdir, rm, writeFile } from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { assemblePartFiles, assertInside, fileRoot, pruneTmpUploads } from "@/lib/files";
import { saveProdFile } from "@/lib/prod-server";
import { PROD_UPLOAD_CHUNK, PROD_UPLOAD_MAX_BYTES, PROD_UPLOAD_TOO_BIG } from "@/lib/prod-upload";

export const maxDuration = 600;

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const { id } = await ctx.params;
  const form = await req.formData();
  const uploadId = String(form.get("uploadId") || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  const chunkIndex = Number(form.get("chunkIndex"));
  const chunkTotal = Number(form.get("chunkTotal"));
  const chunk = form.get("chunk");
  if (!uploadId || !(chunk instanceof File) || chunk.size === 0 || chunk.size > PROD_UPLOAD_CHUNK) {
    return NextResponse.json({ error: "Нет куска" }, { status: 400 });
  }
  if (!Number.isInteger(chunkIndex) || !Number.isInteger(chunkTotal) || chunkIndex < 0 || chunkIndex >= chunkTotal) {
    return NextResponse.json({ error: "Неверный кусок" }, { status: 400 });
  }
  if (chunkTotal * PROD_UPLOAD_CHUNK > PROD_UPLOAD_MAX_BYTES + PROD_UPLOAD_CHUNK) {
    return NextResponse.json({ error: PROD_UPLOAD_TOO_BIG }, { status: 413 });
  }
  void pruneTmpUploads("tmp-prod");
  const dir = assertInside(fileRoot(), path.join(/* turbopackIgnore: true */ fileRoot(), "tmp-prod", `${session.user.id}-${uploadId}`.slice(0, 120)));
  await mkdir(dir, { recursive: true });
  const part = assertInside(dir, path.join(dir, `${String(chunkIndex).padStart(5, "0")}.part`));
  await writeFile(/* turbopackIgnore: true */ part, Buffer.from(await chunk.arrayBuffer()));
  if (chunkIndex < chunkTotal - 1) return NextResponse.json({ ok: true, chunk: chunkIndex });
  try {
    const assembled = await assemblePartFiles(dir, chunkTotal, PROD_UPLOAD_MAX_BYTES).catch((e) => {
      if (e instanceof Error && e.message === "Файл слишком большой") throw new Error(PROD_UPLOAD_TOO_BIG);
      throw e;
    });
    const rec = await saveProdFile({
      user: session.user,
      taskId: id,
      srcPath: assembled.path,
      size: assembled.size,
      originalName: String(form.get("fileName") || "file"),
      mime: String(form.get("mime") || ""),
      maxBytes: PROD_UPLOAD_MAX_BYTES,
      kind: String(form.get("kind") || "playblast"),
    });
    return NextResponse.json({ id: rec.id, name: rec.originalName, unc: rec.uncPath, size: rec.size });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Ошибка" }, { status: 400 });
  } finally {
    await rm(/* turbopackIgnore: true */ dir, { recursive: true, force: true });
  }
}
