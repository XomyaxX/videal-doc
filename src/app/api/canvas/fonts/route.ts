import { NextRequest, NextResponse } from "next/server";
import { canvasFileGuard } from "@/lib/canvas";
import { fontErrorResponse } from "@/lib/canvas-design/fonts/http";
import { listOrgFonts, uploadOrgFont } from "@/lib/canvas-design/fonts/service";

export async function GET(req: NextRequest) {
  const fileId = req.nextUrl.searchParams.get("fileId") || "";
  if (!fileId) return NextResponse.json({ error: "Не указан холст" }, { status: 400 });
  const guard = await canvasFileGuard(req, fileId, "viewer");
  if (!guard.ok) return guard.res;
  try {
    const data = await listOrgFonts(actorOf(guard.user), guard.role === "editor" || guard.role === "owner");
    return NextResponse.json(data);
  } catch (error) {
    return fontErrorResponse(error);
  }
}

export async function POST(req: NextRequest) {
  const fileId = req.nextUrl.searchParams.get("fileId") || "";
  if (!fileId) return NextResponse.json({ error: "Не указан холст" }, { status: 400 });
  const guard = await canvasFileGuard(req, fileId, "editor");
  if (!guard.ok) return guard.res;
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !file || typeof file === "string") return NextResponse.json({ error: "Нет файла" }, { status: 400 });
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const res = await uploadOrgFont(actorOf(guard.user), true, bytes, file.name || "font");
    return NextResponse.json(res, { status: res.reused ? 200 : 201 });
  } catch (error) {
    return fontErrorResponse(error);
  }
}

function actorOf(user: { id: string; roleCode: string }) {
  return { id: user.id, superadmin: user.roleCode === "superadmin" };
}
