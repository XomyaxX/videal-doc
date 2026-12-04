import { NextRequest, NextResponse } from "next/server";
import { canvasErrorResponse, canvasFileGuard } from "@/lib/canvas";
import { setFavorite } from "@/lib/canvas-sharing";

type Ctx = { params: Promise<{ id: string }> };

async function toggle(req: NextRequest, ctx: Ctx, on: boolean) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  try {
    await setFavorite(guard.user, id, on, guard.ip);
    return NextResponse.json({ favorite: on });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}

export const PUT = (req: NextRequest, ctx: Ctx) => toggle(req, ctx, true);
export const DELETE = (req: NextRequest, ctx: Ctx) => toggle(req, ctx, false);
