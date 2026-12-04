import { NextRequest, NextResponse } from "next/server";
import { canvasFileGuard } from "@/lib/canvas";
import { capabilitiesFor } from "@/lib/canvas-design/fonts/capabilities-load";
import { fontErrorResponse } from "@/lib/canvas-design/fonts/http";

export async function GET(req: NextRequest) {
  const fileId = req.nextUrl.searchParams.get("fileId") || "";
  const family = (req.nextUrl.searchParams.get("family") || "").trim().slice(0, 200);
  const weight = Number(req.nextUrl.searchParams.get("weight") || "400");
  const italic = req.nextUrl.searchParams.get("italic") === "1";
  if (!fileId || !family || !Number.isFinite(weight)) return NextResponse.json({ error: "Не указан шрифт" }, { status: 400 });
  const guard = await canvasFileGuard(req, fileId, "viewer");
  if (!guard.ok) return guard.res;
  try {
    const caps = await capabilitiesFor(family, weight, italic);
    if (!caps) return NextResponse.json({ known: false, features: [], axes: [] });
    return NextResponse.json({ known: true, features: caps.features, axes: caps.axes });
  } catch (error) {
    return fontErrorResponse(error);
  }
}
