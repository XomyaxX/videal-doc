import { NextRequest, NextResponse } from "next/server";
import { auditRequestIp } from "@/lib/audit";
import { completePasswordReset } from "@/lib/password-reset";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const result = await completePasswordReset({
    token: String(body?.token || ""),
    next: String(body?.next || ""),
    confirm: String(body?.confirm || ""),
    ip: auditRequestIp(req) || "unknown",
  });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true });
}
