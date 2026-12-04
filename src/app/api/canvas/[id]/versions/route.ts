import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { canvasFileGuard, canvasErrorResponse, createNamedVersion, listVersions } from "@/lib/canvas";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  try {
    return NextResponse.json({ versions: await listVersions(id) });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "editor");
  if (!guard.ok) return guard.res;
  const parsed = z.object({ label: z.string().max(120).default("") }).safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте название версии" }, { status: 400 });
  try {
    const v = await createNamedVersion(guard.user, id, parsed.data.label, guard.ip);
    return NextResponse.json({ id: v.id, version: v.version, label: v.label }, { status: 201 });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
