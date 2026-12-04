import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  actorBlocked, canManageSupport, filterRecipients, newTicketRecipients, supportEnabled, supportNotify,
} from "@/lib/support";

const NF = () => NextResponse.json({ error: "Не найдено" }, { status: 404 });
const MAIL_ON_COMMENT = () => (process.env.SUPPORT_COMMENT_EMAIL || "").trim() === "1";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!supportEnabled()) return NF();
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const user = session.user;
  const { id } = await ctx.params;
  const manage = await canManageSupport(user);
  const t = await prisma.supportTicket.findUnique({ where: { id } });
  if (!t || (!manage && t.createdById !== user.id)) return NF();
  const blocked = actorBlocked(user);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const body = String(b.body || "").trim();
  if (!body || body.length > 10000) return NextResponse.json({ error: "Комментарий пуст или длиннее 10 000 символов" }, { status: 400 });
  const c = await prisma.supportTicketComment.create({ data: { ticketId: id, authorId: user.id, body } });
  await prisma.supportTicket.update({ where: { id }, data: { updatedAt: new Date() } });
  // Другая сторона: автор → исполнитель (или владельцы, если не назначен); менеджер → автор (+ исполнитель).
  const targets = user.id === t.createdById
    ? (t.assigneeId ? [t.assigneeId] : await newTicketRecipients())
    : [t.createdById, t.assigneeId];
  const r = await filterRecipients(targets, user.id);
  await supportNotify(r, { title: `Комментарий к IT-заявке: ${t.title}`, body: `${user.fullName}: ${body.slice(0, 200)}`, link: `/support/${id}`, withMail: MAIL_ON_COMMENT() });
  return NextResponse.json(c, { status: 201 });
}
