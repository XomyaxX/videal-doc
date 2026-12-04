/**
 * Уведомления раздела «Холст» (SCHEMA v1.2 §3.2, v1.2.1): только in-app Notification (колокольчик); web-push и email выключены.
 * EMAIL ВЫКЛЮЧЕН ЖЁСТКО: notify() из ./notify НЕ используется (он копирует письма в АХО/руководителям через
 * mailInboxCopy). Флаг CANVAS_COMMENT_EMAIL — константа false, env не читается; включение — только правкой кода
 * по слову владельца. Тест canvas-access.test.ts проверяет, что этот модуль и canvas-comments.ts не импортируют
 * ./notify и ./mail.
 */
import { prisma } from "./prisma";

export const CANVAS_COMMENT_EMAIL = false as const;

/** 13.11, п.6: только колокольчик CRM. Env не может включить push, как и email. */
export function canvasCommentPushOn() {
  return false;
}

/** Имя оставлено ради совместимости вызовов; push не отправляется. */
export async function notifyInAppAndPush(opts: { userId: string; title: string; body?: string; link?: string }) {
  const row = await prisma.notification.create({
    data: { userId: opts.userId, title: opts.title.slice(0, 200), body: (opts.body || "").slice(0, 500), link: opts.link || "", urgency: "normal" },
  });
  return row.id;
}
