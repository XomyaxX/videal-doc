import { NextRequest, NextResponse } from "next/server";
import { auditRequestIp } from "@/lib/audit";
import { RESET_NEUTRAL_MESSAGE, requestPasswordReset } from "@/lib/password-reset";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const ident = String(body?.login || body?.email || body?.ident || "");
  const ip = auditRequestIp(req) || "unknown";
  const result = await requestPasswordReset({ ident, ip });
  return NextResponse.json({ message: result.message || RESET_NEUTRAL_MESSAGE });
}
