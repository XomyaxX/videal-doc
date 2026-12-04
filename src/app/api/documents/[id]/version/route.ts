import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { crmMaxUploadBytes, formFileEntry, saveFormFile, uploadErrorStatus } from "@/lib/big-upload";
import { audit } from "@/lib/audit";
import { notifyMany } from "@/lib/notify";
import { userCan } from "@/lib/types";
import { ensureDocumentRevisions } from "@/lib/document-revisions";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const { id } = await params;
  const doc = await prisma.document.findFirst({
    where: { id, deletedAt: null },
    include: { recipients: { select: { userId: true } } },
  });
  if (!doc) return NextResponse.json({ error: "Нет документа" }, { status: 404 });
  const canEdit = doc.authorId === session.user.id || userCan(session.user, "docs.manage");
  if (!canEdit) return NextResponse.json({ error: "Нет права менять файл" }, { status: 403 });

  const form = await req.formData();
  const file = formFileEntry(form, "file");
  const note = String(form.get("note") || "").trim();
  if (!file) {
    return NextResponse.json({ error: "Приложите новый файл" }, { status: 400 });
  }
  const settings = await prisma.appSettings.findUnique({ where: { id: "default" } });
  const maxBytes = crmMaxUploadBytes(settings);
  let saved;
  try {
    saved = await saveFormFile(file, { userId: session.user.id, maxBytes });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Файл" }, { status: uploadErrorStatus(e) });
  }

  await ensureDocumentRevisions(doc);
  const next = doc.version + 1;
  await prisma.$transaction([
    prisma.document.update({
      where: { id: doc.id },
      data: { originalFileId: saved.id, version: next },
    }),
    prisma.documentRevision.create({
      data: {
        documentId: doc.id,
        version: next,
        fileId: saved.id,
        note: note || `Версия ${next}`,
        authorId: session.user.id,
      },
    }),
    prisma.documentRecipient.updateMany({
      where: { documentId: doc.id },
      data: {
        viewedAt: null,
        ackedAt: null,
        signedAt: null,
        signedFileId: "",
        approvedAt: null,
        rejectedAt: null,
        rejectReason: "",
      },
    }),
  ]);
  await notifyMany(
    doc.recipients.map((r) => r.userId),
    {
      title: `Обновлён документ: версия ${next}`,
      body: `${doc.title} (${doc.number})`,
      link: `/documents/${doc.id}`,
      urgency: "urgent",
    },
  );
  await audit({
    userId: session.user.id,
    action: "document.version",
    entity: "document",
    entityId: doc.id,
    details: `v${next} ${saved.originalName}`,
  });
  return NextResponse.json({ ok: true, version: next });
}
