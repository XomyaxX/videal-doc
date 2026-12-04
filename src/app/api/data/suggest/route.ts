import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { canViewData, normalizeRel, suggestData } from "@/lib/share-data";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  if (!canViewData(session.user)) return NextResponse.json({ error: "Нет права" }, { status: 403 });
  let rel = "";
  try {
    rel = normalizeRel(req.nextUrl.searchParams.get("p") || "");
  } catch {
    return NextResponse.json({ error: "Некорректный путь" }, { status: 400 });
  }
  const q = req.nextUrl.searchParams.get("q") || "";
  try {
    const data = await suggestData(rel, q);
    return NextResponse.json(data);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Нет папки" }, { status: 400 });
  }
}
