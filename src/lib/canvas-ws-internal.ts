import { timingSafeEqual } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { canvasFlagOn, isLoopbackRequest } from "@/lib/canvas";

/**
 * Охрана /api/canvas/ws-internal/* (сайдкар → CRM). Только loopback без прокси-заголовков (isLoopbackRequest)
 * и заголовок X-Canvas-Internal = env CANVAS_WS_SECRET (timingSafeEqual). Иначе — 404, как будто маршрута нет.
 */
export function wsInternalGuard(req: NextRequest): NextResponse | null {
  const notFound = NextResponse.json({ error: "Not found" }, { status: 404 });
  const secret = process.env.CANVAS_WS_SECRET || "";
  if (!secret || !canvasFlagOn() || !isLoopbackRequest(req)) return notFound;
  const got = Buffer.from(req.headers.get("x-canvas-internal") || "");
  const exp = Buffer.from(secret);
  if (got.length !== exp.length || !timingSafeEqual(got, exp)) return notFound;
  return null;
}
