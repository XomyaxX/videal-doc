import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { CanvasError, canvasAccess, loadDesignMeta, loadDoc, requireCanvasRole } from "@/lib/canvas";
import { roleAtLeast } from "@/lib/canvas-access";
import { CanvasEditor } from "./CanvasEditor";
import { DesignEditor } from "./DesignEditor";
import { canvasLimits } from "@/lib/canvas-assets";

export const dynamic = "force-dynamic";

/** Адрес сайдкара для браузера (этап 5): CANVAS_WS_PUBLIC_URL, напр. «/canvas-ws» за nginx. Пусто — только REST. */
function canvasWsUrl(): string | null {
  const v = (process.env.CANVAS_WS_PUBLIC_URL || "").trim();
  return v || null;
}

export default async function CanvasPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const access = await canvasAccess(user);
  if (!access.view) notFound();
  const { id } = await params;
  // SCHEMA v1.3 §3.6: нет роли на файл → 404 (существование не раскрываем); canvas.manage на чужом — аудит при каждом открытии.
  let engine: string;
  let role: Awaited<ReturnType<typeof requireCanvasRole>>["role"];
  let visibility: string;
  try {
    const r = await requireCanvasRole(user, id, "viewer", { forceAudit: true });
    engine = r.row.engine;
    role = r.role;
    visibility = r.row.visibility;
  } catch (error) {
    if (error instanceof CanvasError && error.status === 404) notFound();
    throw error;
  }
  const canEdit = roleAtLeast(role, "editor");
  if (engine === "yjs") {
    // Этап 2: дизайн-редактор (react-konva + Yjs). Документ клиент берёт GET /api/canvas/:id/doc (octet-stream).
    const meta = await loadDesignMeta(id);
    return (
      <DesignEditor
        canvasId={id}
        title={meta.file.title}
        initialVersion={meta.version}
        canEdit={canEdit}
        meId={user.id}
        wsUrl={canvasWsUrl()}
        limits={canvasLimits()}
        role={role}
        visibility={visibility}
        assets={meta.assets}
      />
    );
  }
  let data;
  try {
    data = await loadDoc(id);
  } catch (error) {
    if (error instanceof CanvasError && error.status === 404) notFound();
    throw error;
  }
  return (
    <CanvasEditor
      canvasId={id}
      title={data.file.title}
      initialVersion={data.version}
      initialDoc={data.doc}
      assets={data.assets}
      canEdit={canEdit}
      canManage={false /* 2.1-a: править/удалять можно только свои комментарии */}
      meId={user.id}
      links={{ departmentName: data.file.departmentName, workBoardTaskTitle: data.file.workBoardTaskTitle }}
      limits={canvasLimits()}
      visibility={visibility}
      role={role}
    />
  );
}
