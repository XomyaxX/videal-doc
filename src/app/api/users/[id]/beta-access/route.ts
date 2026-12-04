import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { auditRequestIp } from "@/lib/audit";
import { canManageBetaAccess, listBetaFeatureState, setUserBetaFeatures } from "@/lib/beta-access";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || !canManageBetaAccess(session.user)) {
    return NextResponse.json({ error: "Только суперадмин может выдавать доступ к бета-тестам" }, { status: 403 });
  }
  const { id } = await params;
  const values = await listBetaFeatureState(id);
  return NextResponse.json({ values }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const features = body?.features;
  if (!features || typeof features !== "object" || Array.isArray(features)) {
    return NextResponse.json({ error: "Не указаны разделы" }, { status: 400 });
  }
  const normalized: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(features as Record<string, unknown>)) {
    normalized[key] = Boolean(value);
  }
  const result = await setUserBetaFeatures({
    actor: { id: session.user.id, roleCode: session.user.roleCode },
    targetUserId: id,
    features: normalized,
    ip: auditRequestIp(req),
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ values: result.values }, { headers: { "Cache-Control": "no-store" } });
}
