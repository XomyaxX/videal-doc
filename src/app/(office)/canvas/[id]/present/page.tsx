import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { CanvasError, canvasAccess, requireCanvasRole } from "@/lib/canvas";
import { PresentGate } from "./PresentGate";
import { readPresentPage } from "@/lib/canvas-design/view-proto/prototype";

export const dynamic = "force-dynamic";

/** Те же права, что у просмотра холста: без доступа к разделу или к файлу — 404. */
export default async function PresentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const access = await canvasAccess(user);
  if (!access.view) notFound();
  const { id } = await params;
  let engine: string;
  let title: string;
  try {
    const r = await requireCanvasRole(user, id, "viewer", { forceAudit: true });
    engine = r.row.engine;
    title = r.row.title;
  } catch (error) {
    if (error instanceof CanvasError && error.status === 404) notFound();
    throw error;
  }
  // QA C-7: ?page=<id> — страница, с которой начинать показ
  const startPage = readPresentPage((await searchParams).page);
  return <PresentGate canvasId={id} title={title} design={engine === "yjs"} startPage={startPage} />;
}
