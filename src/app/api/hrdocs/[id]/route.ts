import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/notify";
import { archiveHrLetter, archiveHrScan } from "@/lib/archive";
import { notifyHrSubmitted } from "@/lib/hr-submit";
import { USER_SAFE_ORG_SELECT } from "@/lib/user-public";
import { HR_SUBMITTABLE_STATUSES, hrStatusUpdateConflict, revokeHrGuard, validateHrPayload } from "@/lib/hrdocs";
import { decideHrRequest, tryHrStatusUpdate, withdrawHrRequest } from "@/lib/hrdocs-status";


async function load(id: string) {
  return prisma.hrRequest.findUnique({
    where: { id },
    include: {
      author: { select: USER_SAFE_ORG_SELECT },
      manager: { select: USER_SAFE_ORG_SELECT },
    },
  });
}

function canSee(
  user: { id: string; roleCode: string; permissions: string[] },
  row: { authorId: string; managerId: string },
) {
  return row.authorId === user.id || row.managerId === user.id;
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const { id } = await ctx.params;
  const row = await load(id);
  if (!row || !canSee(session.user, row)) return NextResponse.json({ error: "Нет" }, { status: 404 });
  return NextResponse.json({ row });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const { id } = await ctx.params;
  const row = await load(id);
  if (!row || !canSee(session.user, row)) return NextResponse.json({ error: "Нет" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");
  const mine = row.authorId === session.user.id;
  const theirs = row.managerId === session.user.id;

  if (action === "save" && mine && ["draft", "rework"].includes(row.status)) {
    if (body.payload) {
      const invalid = validateHrPayload(row.type, body.payload as Record<string, string>);
      if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
    }
    await prisma.hrRequest.update({
      where: { id },
      data: {
        managerId: body.managerId || row.managerId,
        payloadJson: body.payload ? JSON.stringify(body.payload) : row.payloadJson,
      },
    });
    await archiveHrLetter(id, true);
    return NextResponse.json({ ok: true });
  }

  if (action === "attach" && mine && ["draft", "signed", "rework"].includes(row.status)) {
    const fileId = String(body.fileId || "");
    if (!fileId) return NextResponse.json({ error: "Прикрепите скан" }, { status: 400 });
    await prisma.hrRequest.update({
      where: { id },
      data: { signedFileId: fileId, status: "signed" },
    });
    await archiveHrScan(id);
    return NextResponse.json({ ok: true });
  }

  if (action === "submit" && mine) {
    const count = await tryHrStatusUpdate(prisma, {
      id,
      from: HR_SUBMITTABLE_STATUSES,
      data: { status: "review" },
    });
    if (count === 0) {
      return NextResponse.json({ error: hrStatusUpdateConflict("submit") }, { status: 409 });
    }
    await archiveHrLetter(id, true);
    if (row.signedFileId) await archiveHrScan(id);
    await notifyHrSubmitted({ ...row, id }, session.user.id);
    return NextResponse.json({ ok: true });
  }

  if (action === "withdraw") {
    const gate = revokeHrGuard(session.user.id, row);
    if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
    const result = await withdrawHrRequest(
      prisma,
      {
        id,
        managerId: row.managerId,
        number: row.number,
        title: row.title,
        status: row.status,
        type: row.type,
        payloadJson: row.payloadJson,
      },
      notify,
    );
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true });
  }

  if ((action === "accept" || action === "reject" || action === "rework") && theirs) {
    const result = await decideHrRequest(
      prisma,
      {
        id,
        authorId: row.authorId,
        number: row.number,
        action,
        note: String(body.note || ""),
      },
      notify,
    );
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Неизвестное действие" }, { status: 400 });
}
