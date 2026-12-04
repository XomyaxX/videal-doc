/**
 * CRM → сайдкар realtime: POST /ws-internal/revoke {fileId, userId?} (CONTRACT-realtime.md, SCHEMA §2.2 Q8).
 * Сайдкар переспрашивает ws-auth для открытых соединений: отказ → закрыть (4403 «revoked»), read-only → понизить.
 * Один файл — revokeCanvasSessions из пакета realtime (@/lib/canvas-yjs, никогда не бросает). Здесь — только обёртка
 * «по всем дизайн-файлам» для logout/увольнения/смены ролей (у /revoke обязателен fileId). Без CANVAS_WS_SECRET — no-op.
 */
import { prisma } from "./prisma";
import { revokeCanvasSessions } from "./canvas-yjs";

async function postRevoke(fileId: string, userId?: string | null): Promise<number> {
  const r = await revokeCanvasSessions(fileId, userId);
  return r.status === "ok" ? r.affected : 0;
}

/**
 * fileId — один файл (смена участников/linkAccess, корзина); без fileId — все дизайн-файлы
 * (logout, увольнение, смена роли/кодов прав). Возвращает число затронутых соединений.
 */
export async function revokeCanvasAccess(opts: { fileId?: string; userId?: string | null }): Promise<number> {
  if (!process.env.CANVAS_WS_SECRET) return 0;
  if (opts.fileId) return postRevoke(opts.fileId, opts.userId);
  const files = await prisma.canvasFile.findMany({ where: { engine: "yjs" }, select: { id: true }, take: 5000 }).catch(() => []);
  let affected = 0;
  for (let i = 0; i < files.length; i += 8) {
    const part = await Promise.all(files.slice(i, i + 8).map((f) => postRevoke(f.id, opts.userId)));
    affected += part.reduce((a, b) => a + b, 0);
  }
  return affected;
}

/** Не ждать ответа (вызов из роутов logout/users/roles). */
export function revokeCanvasAccessSoon(opts: { fileId?: string; userId?: string | null }) {
  void revokeCanvasAccess(opts).catch(() => 0);
}
