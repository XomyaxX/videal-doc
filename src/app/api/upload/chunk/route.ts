import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { adoptUpload, crmMaxUploadBytesNow, finishUpload, receiveChunk, storedFileRealSize, uploadErrorStatus, type AssembledUpload } from "@/lib/big-upload";
import { rateLimit } from "@/lib/login-guard";

export const maxDuration = 600;

/**
 * Большое вложение CRM (документы, авансы, запросы средств, реестр, чаты /prod, заявки) кусками ≤ 16 МБ, до CRM_MAX_UPLOAD_MB (5 ГБ).
 * На последнем куске файл становится StoredFile (владелец — загрузивший); форма потом передаёт «staged:<id>» вместо файла.
 * Права на сам документ/чек/запрос проверяет маршрут, который принимает форму. Тип файла — тот же allowlist, что у обычной загрузки.
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  if (!rateLimit(`upload-chunk:${session.user.id}`, 2000, 60 * 1000)) {
    return NextResponse.json({ error: "Слишком много запросов. Подождите минуту." }, { status: 429 });
  }
  let u: AssembledUpload | null = null;
  try {
    const form = await req.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: "Нет куска файла" }, { status: 400 });
    const maxBytes = await crmMaxUploadBytesNow();
    u = await receiveChunk({ userId: session.user.id, form, maxBytes, subdir: "tmp-upload" });
    if (!u) return NextResponse.json({ ok: true, chunk: Number(form.get("chunkIndex")) });
    const rec = await adoptUpload(u, { originalName: u.name, userId: session.user.id });
    return NextResponse.json({ id: rec.id, staged: `staged:${rec.id}`, name: rec.originalName, mime: rec.mimeType, size: await storedFileRealSize(rec) }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Ошибка загрузки" }, { status: uploadErrorStatus(e) });
  } finally {
    await finishUpload(u);
  }
}
