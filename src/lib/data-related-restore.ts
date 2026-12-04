/**
 * «Вернуть архив» в блоке «Связанные файлы» (Data): v2 — превью без записи (sha256, по пути/по имени, конфликты),
 * применение после подтверждения, старые версии в Data/.vd-versions, аудит DataRestoreRun/Action, откат при сбое
 * (src/lib/restore-v2). Включается флагом DATA_RELATED_RESTORE=1 в .env и рестартом, без пересборки.
 * По умолчанию (флаг не задан или не «1») — выключено для всех, включая суперадмина.
 *
 * Кому доступно — DATA_RELATED_RESTORE_SCOPE (тоже .env + рестарт):
 *  - не задан / «superadmin» (по умолчанию) — кнопка, превью, применение, история и версии только у суперадмина;
 *  - «all» — у всех активных сотрудников с доступом к Data: история и версии видны при праве data.view,
 *    вернуть архив / вернуть версию — только при праве data.work (то же право, что «Загрузить» и «Заменить файл» в Data),
 *    и только туда, куда сервер может записать (проверка по каждому целевому пути — restore-v2/access-fs.ts).
 * Уволенные и неактивные (User.status ≠ active, удалённые) — закрыто явно, даже если сессия ещё жива.
 */
import { userCan } from "./types";

export const RELATED_RESTORE_DISABLED_MESSAGE =
  "Возврат архива временно отключён: готовится безопасная версия с проверкой изменений и сохранением старых версий";
export const RESTORE_SUPERADMIN_ONLY_MESSAGE = "Возврат архива сейчас доступен только суперадмину";
export const RESTORE_NO_WRITE_MESSAGE =
  "Вернуть архив может только сотрудник с правом «Писать в папку Data». У вас только просмотр — попросите руководителя или администратора";
export const RESTORE_NO_VIEW_MESSAGE = "Нет доступа к разделу Data";
export const RESTORE_INACTIVE_MESSAGE = "Доступ закрыт: учётная запись не активна (уволен или отключён)";

export type RestoreScope = "all" | "superadmin";

export type RestoreAccess = {
  /** Флаг DATA_RELATED_RESTORE=1. */
  enabled: boolean;
  scope: RestoreScope;
  /** История возвратов и список версий. */
  view: boolean;
  /** Загрузить архив, превью, применить, вернуть версию. */
  apply: boolean;
  /** Почему нельзя (пусто, если apply). */
  reason: string;
};

type AccessUser = {
  roleCode: string;
  permissions: string[];
  status?: string;
  suspension?: { readOnly?: boolean } | null;
};

export function relatedRestoreEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return String(env["DATA_RELATED_RESTORE"] ?? "").trim() === "1";
}

export function relatedRestoreScope(env: Record<string, string | undefined> = process.env): RestoreScope {
  return String(env["DATA_RELATED_RESTORE_SCOPE"] ?? "").trim().toLowerCase() === "all" ? "all" : "superadmin";
}

function isSuperadmin(user: AccessUser) {
  if (user.suspension?.readOnly) return false;
  return user.roleCode === "superadmin" || user.permissions.includes("superadmin");
}

/** Единая проверка доступа к «Вернуть архив» (UI и все API возврата). */
export function restoreAccess(
  user: AccessUser | null | undefined,
  env: Record<string, string | undefined> = process.env,
): RestoreAccess {
  const scope = relatedRestoreScope(env);
  const no = (reason: string): RestoreAccess => ({ enabled: relatedRestoreEnabled(env), scope, view: false, apply: false, reason });
  if (!relatedRestoreEnabled(env)) return { enabled: false, scope, view: false, apply: false, reason: RELATED_RESTORE_DISABLED_MESSAGE };
  if (!user) return no(RESTORE_NO_VIEW_MESSAGE);
  if (user.status !== undefined && user.status !== "active") return no(RESTORE_INACTIVE_MESSAGE);
  const view = userCan(user, "data.view");
  const work = userCan(user, "data.work");
  if (!view) return no(RESTORE_NO_VIEW_MESSAGE);
  if (scope === "superadmin") {
    const sa = isSuperadmin(user);
    return { enabled: true, scope, view: sa, apply: sa && work, reason: sa && work ? "" : RESTORE_SUPERADMIN_ONLY_MESSAGE };
  }
  return { enabled: true, scope, view: true, apply: work, reason: work ? "" : RESTORE_NO_WRITE_MESSAGE };
}
