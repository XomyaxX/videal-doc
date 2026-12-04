import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE } from "@/lib/auth";
import { revokeCanvasAccessSoon } from "@/lib/canvas-revoke";

export async function POST() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const s = await prisma.session.findUnique({ where: { token }, select: { userId: true } }).catch(() => null);
    await prisma.session.deleteMany({ where: { token } });
    // Холст (этап 5): закрыть открытые WS-сессии этого входа — ws-auth без сессии ответит 401.
    if (s?.userId) revokeCanvasAccessSoon({ userId: s.userId });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}
