import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { canvasApiGuard, canvasErrorResponse, createCanvasFile, listCanvasFiles, type CanvasListScope } from "@/lib/canvas";
import { resolveTemplateCreate, templateSeed } from "@/lib/canvas-templates/seed";

/** Список — только доступные файлы (SCHEMA v1.3 §3.6, правила 1–6). ?scope=mine|shared|department|all&responsibleId=&favorite=1&q=&trash=1 */
export async function GET(req: NextRequest) {
  const guard = await canvasApiGuard(req, "view");
  if (!guard.ok) return guard.res;
  try {
    const sp = req.nextUrl.searchParams;
    const scopeRaw = sp.get("scope");
    const scope: CanvasListScope = scopeRaw === "mine" || scopeRaw === "shared" || scopeRaw === "department" ? scopeRaw : "all";
    const files = await listCanvasFiles(guard.user, {
      trash: sp.get("trash") === "1",
      scope,
      responsibleId: sp.get("responsibleId") || null,
      favorite: sp.get("favorite") === "1",
      q: sp.get("q") || "",
    });
    return NextResponse.json({ files, access: guard.access });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}

const createSchema = z.object({
  // Волна 5, п.52: без названия — «Новый мудборд/дизайн» или имя шаблона; без kind — тип шаблона или мудборд.
  title: z.string().max(200).optional(),
  kind: z.enum(["board", "design"]).optional(), // design → engine=yjs (этап 2)
  templateId: z.string().max(40).nullable().optional(),
  departmentId: z.string().min(1).nullable().optional(),
  workBoardTaskId: z.string().min(1).nullable().optional(),
  // 2.1-a: «Только я» (по умолчанию) или «Отдел»
  visibility: z.enum(["private", "department"]).default("private"),
  departmentRole: z.enum(["viewer", "commenter"]).default("viewer"),
});

export async function POST(req: NextRequest) {
  const guard = await canvasApiGuard(req, "edit");
  if (!guard.ok) return guard.res;
  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте поля" }, { status: 400 });
  const { templateId, ...rest } = parsed.data;
  const tplPick = resolveTemplateCreate({ templateId, kind: rest.kind, title: rest.title });
  if (!tplPick.ok) return NextResponse.json({ error: tplPick.error }, { status: 400 });
  try {
    const seed = tplPick.tpl ? templateSeed(tplPick.tpl, tplPick.kind) : undefined;
    const file = await createCanvasFile(
      guard.user,
      { ...rest, title: tplPick.title, kind: tplPick.kind, templateId: tplPick.tpl?.id ?? null },
      guard.ip,
      seed,
    );
    return NextResponse.json({ file }, { status: 201 });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
