/**
 * Запасной точечный доступ через env (список id через запятую). Роль не меняется.
 * Проверка «можно ли человеку раздел» — hasBetaAccess / isBetaGranted в beta-access.ts:
 * суперадмин, либо запись в БД, либо (если записи нет) этот список.
 *   WORK_BOARD_ALLOW_USER_IDS — доска задач;
 *   CANVAS_ALLOW_USER_IDS     — Холст (view+edit, без canvas.manage).
 * Некорректные id игнорируются. .env этот пакет не меняет.
 */
const ID_RE = /^[a-z0-9]{20,40}$/;

export function parseAllowIds(raw: string | undefined): Set<string> {
  const out = new Set<string>();
  for (const part of String(raw ?? "").split(/[\s,;]+/)) {
    const id = part.trim();
    if (ID_RE.test(id)) out.add(id);
  }
  return out;
}

export function isAllowedUser(envName: "WORK_BOARD_ALLOW_USER_IDS" | "CANVAS_ALLOW_USER_IDS", userId: string | null | undefined) {
  return Boolean(userId) && parseAllowIds(process.env[envName]).has(String(userId));
}
