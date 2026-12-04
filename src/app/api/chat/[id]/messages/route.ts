import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { bumpUnread, notifyChatMentions, openPayload, requireMember, sealPayload, touchChatSeen } from "@/lib/chat-server";
import { loadCardsForMessages } from "@/lib/chat-widgets";
import { fullName } from "@/lib/names";
import { asSize } from "@/lib/file-size";
import type { ChatAskDto, ChatPayload, ChatPollDto, ChatTaskDto } from "@/lib/chat-types";
import { rateLimit } from "@/lib/login-guard";

const PAGE = 50;
const MAX_FILES = 20;
const SYSTEM_KINDS = ["create", "add", "remove", "leave", "title"];
const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

function serialize(m: {
  id: string;
  authorId: string;
  type: string;
  replyToId: string;
  createdAt: Date;
  editedAt: Date | null;
  deletedAt: Date | null;
  author: { lastName: string; firstName: string; middleName: string; photoFileId: string };
  blobs: { id: string; size: number | bigint; mime: string; originalName: string }[];
  reactions: { userId: string; emoji: string }[];
}, payload: ChatPayload | null, extra?: { poll?: ChatPollDto; ask?: ChatAskDto; task?: ChatTaskDto }) {
  return {
    id: m.id,
    authorId: m.authorId,
    authorName: fullName(m.author),
    lastName: m.author.lastName,
    firstName: m.author.firstName,
    photoFileId: m.author.photoFileId,
    type: m.type,
    replyToId: m.replyToId,
    createdAt: m.createdAt.toISOString(),
    editedAt: m.editedAt ? m.editedAt.toISOString() : null,
    deletedAt: m.deletedAt ? m.deletedAt.toISOString() : null,
    payload: m.deletedAt ? null : payload,
    blobs: m.deletedAt ? [] : m.blobs.map((b) => ({ ...b, size: asSize(b.size) })),
    reactions: m.reactions,
    poll: extra?.poll,
    ask: extra?.ask,
    task: extra?.task,
  };
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const { id } = await ctx.params;
  const member = await requireMember(session.user, id);
  if (!member) return NextResponse.json({ error: "Нет чата" }, { status: 404 });
  void touchChatSeen(session.user.id);
  const before = req.nextUrl.searchParams.get("before") || "";
  const after = req.nextUrl.searchParams.get("after") || "";
  const around = req.nextUrl.searchParams.get("around") || "";
  const include = {
    author: { select: { id: true, lastName: true, firstName: true, middleName: true, photoFileId: true } },
    blobs: { select: { id: true, size: true, mime: true, originalName: true } },
    reactions: { select: { userId: true, emoji: true } },
  };
  let ordered;
  if (around) {
    const row = await prisma.chatMessage.findUnique({ where: { id: around }, select: { id: true, chatId: true, createdAt: true } });
    if (!row || row.chatId !== id) return NextResponse.json({ messages: [] });
    const older = await prisma.chatMessage.findMany({
      where: { chatId: id, createdAt: { lte: row.createdAt } },
      orderBy: { createdAt: "desc" },
      take: 25,
      include,
    });
    const newer = await prisma.chatMessage.findMany({
      where: { chatId: id, createdAt: { gt: row.createdAt } },
      orderBy: { createdAt: "asc" },
      take: 25,
      include,
    });
    ordered = [...[...older].reverse(), ...newer];
  } else {
    const where: { chatId: string; createdAt?: { lt?: Date; gt?: Date } } = { chatId: id };
    // P1: опорное сообщение обязано быть из этого же чата
    if (before) {
      const row = await prisma.chatMessage.findFirst({ where: { id: before, chatId: id }, select: { createdAt: true } });
      if (!row) return NextResponse.json({ messages: [] });
      where.createdAt = { lt: row.createdAt };
    }
    if (after) {
      const row = await prisma.chatMessage.findFirst({ where: { id: after, chatId: id }, select: { createdAt: true } });
      if (!row) return NextResponse.json({ messages: [] });
      where.createdAt = { gt: row.createdAt };
    }
    const rows = await prisma.chatMessage.findMany({
      where,
      orderBy: { createdAt: after ? "asc" : "desc" },
      take: PAGE,
      include,
    });
    ordered = after ? rows : [...rows].reverse();
  }
  const cards = await loadCardsForMessages(
    ordered.filter((m) => !m.deletedAt).map((m) => m.id),
    session.user.id,
  );
  const messages = [];
  for (const m of ordered) {
    const payload = m.deletedAt ? null : await openPayload(m.iv, m.ciphertext);
    messages.push(
      serialize(m, payload, {
        poll: cards.polls.get(m.id),
        ask: cards.asks.get(m.id),
        task: cards.tasks.get(m.id),
      }),
    );
  }
  return NextResponse.json({ messages });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const { id } = await ctx.params;
  const member = await requireMember(session.user, id);
  if (!member || !member.canWrite) return NextResponse.json({ error: "Нет чата" }, { status: 404 });
  if (!rateLimit(`chat-msg:${session.user.id}`, 60, 60 * 1000)) {
    return NextResponse.json({ error: "Слишком часто. Подождите минуту." }, { status: 429 });
  }
  const body = await req.json().catch(() => null);
  const type = String(body?.type || "text");
  const text = String(body?.text || "").slice(0, 8000);
  const replyToId = String(body?.replyToId || "").slice(0, 40);
  const rawBlobIds: unknown[] = Array.isArray(body?.blobIds) ? body.blobIds : [];
  if (rawBlobIds.length > MAX_FILES) return bad("Слишком много файлов");
  const blobIds = [...new Set(rawBlobIds.map((x) => String(x).slice(0, 40)).filter(Boolean))];
  if (!["text", "file", "voice", "system"].includes(type)) {
    return NextResponse.json({ error: "Неизвестный тип" }, { status: 400 });
  }
  const payload: ChatPayload = { v: 1, t: type as ChatPayload["t"] };
  if (text) payload.text = text;
  if (replyToId) payload.replyTo = replyToId;
  // P1: blobIds/files/voice — только собственные, ещё не привязанные блобы этого чата
  const owned = blobIds.length
    ? await prisma.chatBlob.findMany({
        where: { id: { in: blobIds }, chatId: id, createdById: session.user.id, messageId: null },
        select: { id: true, previewId: true, mime: true, size: true },
      })
    : [];
  const ownedMap = new Map(owned.map((b) => [b.id, b]));
  if (ownedMap.size !== blobIds.length) return bad("Недопустимый файл");
  if (body?.files !== undefined && body?.files !== null) {
    if (!Array.isArray(body.files) || body.files.length > MAX_FILES) return bad("Недопустимые файлы");
    const files: NonNullable<ChatPayload["files"]> = [];
    for (const f of body.files as unknown[]) {
      if (!f || typeof f !== "object" || Array.isArray(f)) return bad("Недопустимые файлы");
      const r = f as Record<string, unknown>;
      const blobId = typeof r.blobId === "string" ? r.blobId : "";
      const b = ownedMap.get(blobId);
      if (!b) return bad("Недопустимый файл");
      const name = typeof r.name === "string" ? r.name.slice(0, 255) : "";
      const rawMime = typeof r.mime === "string" ? r.mime.slice(0, 127) : "";
      const mime = /^[\w.+-]+\/[\w.+-]+$/.test(rawMime) ? rawMime : "";
      if (!name || /[\u0000-\u001f]/.test(name)) return bad("Недопустимые файлы");
      const item: NonNullable<ChatPayload["files"]>[number] = { blobId, name, mime: mime || b.mime || "application/octet-stream", size: asSize(b.size) };
      if (r.previewBlobId) {
        if (typeof r.previewBlobId !== "string" || !b.previewId || r.previewBlobId !== b.previewId) return bad("Недопустимый файл");
        item.previewBlobId = b.previewId;
      }
      files.push(item);
    }
    if (files.length) payload.files = files;
  }
  if (body?.voice && typeof body.voice === "object") {
    const v = body.voice as { blobId?: string; mime?: string; durationMs?: number; text?: string };
    const vId = String(v.blobId || "");
    if (!ownedMap.has(vId)) return bad("Недопустимый файл");
    const vMime = String(v.mime || "audio/webm").slice(0, 127);
    payload.voice = {
      blobId: vId,
      mime: /^audio\/[\w.+-]+(;[\w=.+ -]*)?$/.test(vMime) ? vMime : "audio/webm",
      durationMs: Math.min(6 * 3600 * 1000, Math.max(0, Number(v.durationMs) || 0)),
    };
    const transcript = String(v.text || "").trim().slice(0, 32000);
    if (transcript) payload.voice.text = transcript;
  }
  if (body?.system && typeof body.system === "object" && !Array.isArray(body.system)) {
    const sy = body.system as Record<string, unknown>;
    const kind = String(sy.kind || "");
    if (!SYSTEM_KINDS.includes(kind)) return bad("Недопустимое системное сообщение");
    payload.system = { kind };
    if (sy.userId) payload.system.userId = String(sy.userId).slice(0, 40);
    if (sy.extra) payload.system.extra = String(sy.extra).slice(0, 200);
  }
  if (type === "text" && !text.trim()) return NextResponse.json({ error: "Пустое сообщение" }, { status: 400 });
  const sealed = await sealPayload(payload);
  const msg = await prisma.chatMessage.create({
    data: {
      chatId: id,
      authorId: session.user.id,
      type,
      ciphertext: sealed.ciphertext,
      iv: sealed.iv,
      replyToId,
      size: sealed.ciphertext.length,
    },
    include: {
      author: { select: { id: true, lastName: true, firstName: true, middleName: true, photoFileId: true } },
      blobs: { select: { id: true, size: true, mime: true, originalName: true } },
      reactions: { select: { userId: true, emoji: true } },
    },
  });
  if (blobIds.length) {
    await prisma.chatBlob.updateMany({
      where: { id: { in: blobIds }, chatId: id, createdById: session.user.id, messageId: null },
      data: { messageId: msg.id },
    });
  }
  await prisma.chat.update({ where: { id }, data: { lastMessageAt: msg.createdAt } });
  await bumpUnread(id, session.user.id);
  if (type !== "system") {
    const mentionIds = Array.isArray(body?.mentionIds) ? body.mentionIds.map(String) : [];
    void notifyChatMentions({ chatId: id, authorId: session.user.id, text, mentionIds });
  }
  const blobs = await prisma.chatBlob.findMany({
    where: { messageId: msg.id },
    select: { id: true, size: true, mime: true, originalName: true },
  });
  return NextResponse.json(serialize({ ...msg, blobs }, payload));
}
