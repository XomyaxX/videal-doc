import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { crmMaxUploadBytes, formFileEntry, saveFormFile, storedFileRealSize, uploadErrorStatus } from "@/lib/big-upload";
import { prisma } from "@/lib/prisma";
import { userCan } from "@/lib/types";

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const allowed =
    userCan(session.user, "docs.send") ||
    userCan(session.user, "finance.create") ||
    userCan(session.user, "hrdocs.create") ||
    userCan(session.user, "scan.use") ||
    userCan(session.user, "prod.work") ||
    userCan(session.user, "requests.create") ||
    userCan(session.user, "requests.aho");
  if (!allowed) return NextResponse.json({ error: "Нет права загружать" }, { status: 403 });
  const settings = await prisma.appSettings.findUnique({ where: { id: "default" } });
  const maxBytes = crmMaxUploadBytes(settings);
  const form = await req.formData();
  const file = formFileEntry(form, "file");
  if (!file) return NextResponse.json({ error: "Нет файла" }, { status: 400 });
  try {
    const saved = await saveFormFile(file, { userId: session.user.id, maxBytes });
    return NextResponse.json({ id: saved.id, name: saved.originalName, mime: saved.mimeType, size: await storedFileRealSize(saved) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Ошибка загрузки" }, { status: uploadErrorStatus(e) });
  }
}
