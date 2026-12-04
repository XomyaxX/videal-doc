/**
 * «Холст» 2.1-a: приватность и роли на файл (SCHEMA v1.3 §3.6). Чистые функции без БД — их проверяет
 * матрица в canvas-access.test.ts; обёртки с Prisma (canvasRoleFor, список) — в canvas.ts.
 *
 * Правила (берётся максимум из подходящих):
 * 1. Нет флага или нет canvas.view → null.
 * 2. canvas.manage → owner (администратор раздела; открытие чужого приватного — аудит canvas.admin.open).
 * 3. ownerId = user → owner.
 * 4. CanvasMember → его роль; editor без кода canvas.edit понижается до commenter.
 * 5. visibility='department' и user.departmentId = file.departmentId → departmentRole (viewer|commenter).
 * 6. visibility='crm' (режим совместимости) → canvas.edit → editor, иначе viewer.
 * 7. linkAccess ∈ {view, comment} → viewer / commenter (только при открытии по ссылке, в список не добавляет).
 * 8. Иначе null → 404 (существование файла не раскрываем).
 */

export type CanvasRole = "viewer" | "commenter" | "editor" | "owner";
export type CanvasVisibility = "private" | "department" | "crm";
export type MemberRole = "viewer" | "commenter" | "editor";

export const CANVAS_ROLES: CanvasRole[] = ["viewer", "commenter", "editor", "owner"];
export const MEMBER_ROLES: MemberRole[] = ["viewer", "commenter", "editor"];
export const VISIBILITIES: CanvasVisibility[] = ["private", "department", "crm"];
export const DEPARTMENT_ROLES = ["viewer", "commenter"] as const;

const RANK: Record<CanvasRole, number> = { viewer: 1, commenter: 2, editor: 3, owner: 4 };

export function roleRank(role: CanvasRole | null | undefined): number {
  return role ? RANK[role] : 0;
}

export function roleAtLeast(role: CanvasRole | null | undefined, need: CanvasRole): boolean {
  return roleRank(role) >= RANK[need];
}

export function maxRole(...roles: (CanvasRole | null | undefined)[]): CanvasRole | null {
  let best: CanvasRole | null = null;
  for (const r of roles) if (r && roleRank(r) > roleRank(best)) best = r;
  return best;
}

export const ROLE_LABEL: Record<CanvasRole, string> = {
  viewer: "Просмотр",
  commenter: "Комментатор",
  editor: "Редактор",
  owner: "Владелец",
};

export type AccessUser = {
  id: string;
  departmentId: string | null;
  flag: boolean;
  view: boolean;
  edit: boolean;
  manage: boolean;
};

export type AccessFile = {
  ownerId: string | null;
  visibility: string;
  departmentId: string | null;
  departmentRole: string;
  linkAccess: string;
};

export type RoleResult = {
  role: CanvasRole | null;
  /** Роль без правила 2 (canvas.manage): null при role≠null → администратор открывает чужой файл → аудит. */
  roleWithoutManage: CanvasRole | null;
  /** Какое правило дало итоговую роль (для аудита и отладки). */
  via: "manage" | "owner" | "member" | "department" | "crm" | "link" | null;
};

function normMember(role: string | null | undefined, user: AccessUser, isOwnerId: boolean): CanvasRole | null {
  if (!role) return null;
  if (role === "owner") return isOwnerId ? "owner" : user.edit ? "editor" : "commenter"; // owner в CanvasMember — как editor (§3.3)
  if (role === "editor") return user.edit ? "editor" : "commenter";
  if (role === "commenter") return "commenter";
  if (role === "viewer") return "viewer";
  return null;
}

/**
 * Роль на файл. opts.viaLink — пользователь пришёл по ссылке (страница/API по прямому id): правило 7 действует.
 * Для списка (listWhere) правило 7 не применяется.
 */
export function resolveCanvasRole(
  user: AccessUser,
  file: AccessFile,
  memberRole: string | null | undefined,
  opts: { viaLink?: boolean } = { viaLink: true },
): RoleResult {
  if (!user.flag || !user.view) return { role: null, roleWithoutManage: null, via: null };
  const cands: [CanvasRole | null, RoleResult["via"]][] = [];
  const isOwner = Boolean(file.ownerId) && file.ownerId === user.id;
  if (isOwner) cands.push(["owner", "owner"]);
  cands.push([normMember(memberRole, user, isOwner), "member"]);
  if (file.visibility === "department" && file.departmentId && user.departmentId === file.departmentId) {
    cands.push([file.departmentRole === "commenter" ? "commenter" : "viewer", "department"]);
  }
  if (file.visibility === "crm") cands.push([user.edit ? "editor" : "viewer", "crm"]);
  if (opts.viaLink !== false) {
    // edit по ссылке в UI не предлагается; старые данные с linkAccess=edit читаются как comment (не выше).
    if (file.linkAccess === "view") cands.push(["viewer", "link"]);
    if (file.linkAccess === "comment" || file.linkAccess === "edit") cands.push(["commenter", "link"]);
  }
  let best: CanvasRole | null = null;
  let via: RoleResult["via"] = null;
  for (const [r, v] of cands) {
    if (r && roleRank(r) > roleRank(best)) {
      best = r;
      via = v;
    }
  }
  const roleWithoutManage = best;
  if (user.manage && roleRank("owner") > roleRank(best)) {
    best = "owner";
    via = "manage";
  }
  return { role: best, roleWithoutManage, via };
}

/** Где показывается файл: бейдж в списке и плашка в «Поделиться». */
export function visibilityLabel(file: { visibility: string; departmentName?: string | null }): string {
  if (file.visibility === "crm") return "Виден всем в разделе";
  if (file.visibility === "department") return `Отдел${file.departmentName ? ` «${file.departmentName}»` : ""}`;
  return "Только приглашённые";
}

/** Какие роли может выдавать участник с ролью actor (editor не выдаёт выше своей; owner/manage — до editor). */
export function canGrant(actor: CanvasRole | null, wanted: MemberRole): boolean {
  if (!roleAtLeast(actor, "editor")) return false;
  return roleRank(wanted) <= roleRank(actor === "owner" ? "editor" : actor);
}

/**
 * QA BUG-21-01: кому можно передать владение. Владелец обязан видеть раздел и уметь править (canvas.view + canvas.edit),
 * иначе передача — тихий обход правила 4 (editor без canvas.edit → commenter) или файл, который владелец не откроет.
 * target = null — сотрудник не найден, уволен, удалён или учётка не активна.
 */
export type TransferBlock = { code: "inactive" | "no_view" | "no_edit"; message: string };

export function transferBlockReason(target: { view: boolean; edit: boolean } | null): TransferBlock | null {
  if (!target) return { code: "inactive", message: "Передать владение можно только работающему сотруднику" };
  if (!target.view) return { code: "no_view", message: "У сотрудника нет доступа к разделу «Холст» (canvas.view) — передать владение нельзя" };
  if (!target.edit) return { code: "no_edit", message: "У сотрудника нет права редактирования (canvas.edit) — передать владение нельзя" };
  return null;
}

/**
 * QA BUG-21-02: открыть холст отделу можно только своему (как при создании, createCanvasFile), canvas.manage — любому.
 * Проверяется, когда меняется цель доступа «Отдел»: включение visibility=department или смена отдела у такого файла.
 */
export function departmentShareAllowed(
  actor: { departmentId: string | null; manage: boolean },
  before: { visibility: string; departmentId: string | null },
  after: { visibility: string; departmentId: string | null },
): boolean {
  if (after.visibility !== "department" || !after.departmentId) return true; // без отдела доступ «Отдел» никому не открыт
  if (before.visibility === "department" && before.departmentId === after.departmentId) return true; // цель не меняется
  if (actor.manage) return true;
  return after.departmentId === actor.departmentId;
}

export const DEPARTMENT_SHARE_DENIED = "Открыть холст можно только своему отделу";

export function isMemberRole(v: unknown): v is MemberRole {
  return typeof v === "string" && (MEMBER_ROLES as string[]).includes(v);
}

export function isVisibility(v: unknown): v is CanvasVisibility {
  return typeof v === "string" && (VISIBILITIES as string[]).includes(v);
}
