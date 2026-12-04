/**
 * Реестр бета-разделов и единая проверка доступа.
 *
 * Доступ: суперадмин ИЛИ запись UserBetaAccess.granted=true ИЛИ
 * (записи нет И id есть в соответствующем *_ALLOW_USER_IDS).
 * Запись granted=false перекрывает env — снятие в UI реально отбирает доступ,
 * .env при этом не меняется.
 *
 * Сейчас в коде только два списка *_ALLOW_USER_IDS: Холст и доска задач.
 * «Убрать фон» (CANVAS_BG_REMOVE) — глобальный флаг, не персональный список.
 */
import { audit } from "./audit";
import { parseAllowIds } from "./access-allowlist";

export const BETA_FEATURES = [
  { key: "canvas", label: "Холст", envName: "CANVAS_ALLOW_USER_IDS" },
  { key: "work_board", label: "Доска задач", envName: "WORK_BOARD_ALLOW_USER_IDS" },
] as const;

export type BetaFeatureKey = (typeof BETA_FEATURES)[number]["key"];

export const BETA_FEATURE_KEYS = BETA_FEATURES.map((f) => f.key) as BetaFeatureKey[];

export type BetaSource = "db" | "env" | "revoked" | "none";

export type BetaFeatureState = {
  key: BetaFeatureKey;
  label: string;
  checked: boolean;
  source: BetaSource;
};

export type BetaLookup = (userId: string, feature: BetaFeatureKey) => Promise<boolean | null> | boolean | null;

type LookupMode = "prisma" | "empty" | BetaLookup;
let lookupMode: LookupMode = "prisma";

/** Для тестов: "empty" — как будто таблицы нет (только env); функция — подмена БД; "prisma" — как в проде. */
export function setBetaLookupForTests(mode: LookupMode) {
  lookupMode = mode;
}

export function isBetaFeatureKey(value: string): value is BetaFeatureKey {
  return (BETA_FEATURE_KEYS as string[]).includes(value);
}

export function envAllowsFeature(feature: BetaFeatureKey, userId: string | null | undefined): boolean {
  if (!userId) return false;
  const spec = BETA_FEATURES.find((f) => f.key === feature);
  if (!spec) return false;
  return parseAllowIds(process.env[spec.envName]).has(String(userId));
}

async function dbGranted(userId: string, feature: BetaFeatureKey): Promise<boolean | null> {
  if (lookupMode === "empty") return null;
  if (typeof lookupMode === "function") return lookupMode(userId, feature);
  try {
    const { prisma } = await import("./prisma");
    const row = await prisma.userBetaAccess.findUnique({
      where: { userId_feature: { userId, feature } },
      select: { granted: true },
    });
    if (!row) return null;
    return row.granted;
  } catch {
    return null;
  }
}

/**
 * Точечный доступ без учёта роли: запись в БД (если есть) важнее env.
 * null в БД → fallback на *_ALLOW_USER_IDS.
 */
export async function isBetaGranted(userId: string | null | undefined, feature: BetaFeatureKey): Promise<boolean> {
  if (!userId) return false;
  const row = await dbGranted(String(userId), feature);
  if (row !== null) return row;
  return envAllowsFeature(feature, userId);
}

/** Единая проверка: суперадмин или точечный доступ (БД / запасной env). */
export async function hasBetaAccess(
  user: { id?: string | null; roleCode?: string | null },
  feature: BetaFeatureKey,
): Promise<boolean> {
  if (user.roleCode === "superadmin") return true;
  return isBetaGranted(user.id, feature);
}

export async function betaFeatureState(userId: string, feature: BetaFeatureKey): Promise<BetaFeatureState> {
  const spec = BETA_FEATURES.find((f) => f.key === feature)!;
  const row = await dbGranted(userId, feature);
  if (row === true) return { key: feature, label: spec.label, checked: true, source: "db" };
  if (row === false) return { key: feature, label: spec.label, checked: false, source: "revoked" };
  if (envAllowsFeature(feature, userId)) return { key: feature, label: spec.label, checked: true, source: "env" };
  return { key: feature, label: spec.label, checked: false, source: "none" };
}

export async function listBetaFeatureState(userId: string): Promise<BetaFeatureState[]> {
  return Promise.all(BETA_FEATURE_KEYS.map((key) => betaFeatureState(userId, key)));
}

/** Есть хотя бы одна включённая бета (не из-за роли суперадмина). */
export async function hasAnyBetaFeature(userId: string): Promise<boolean> {
  const states = await listBetaFeatureState(userId);
  return states.some((s) => s.checked);
}

export async function userIdsWithAnyBeta(userIds: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  await Promise.all(
    userIds.map(async (id) => {
      if (await hasAnyBetaFeature(id)) out.add(id);
    }),
  );
  return out;
}

export function canManageBetaAccess(user: { roleCode?: string | null } | null | undefined): boolean {
  return user?.roleCode === "superadmin";
}

export type BetaAccessWriteResult =
  | { ok: true; values: BetaFeatureState[] }
  | { ok: false; error: string; status: number };

export async function setUserBetaFeatures(opts: {
  actor: { id: string; roleCode: string };
  targetUserId: string;
  features: Record<string, boolean>;
  ip?: string;
}): Promise<BetaAccessWriteResult> {
  if (!canManageBetaAccess(opts.actor)) {
    return { ok: false, error: "Только суперадмин может выдавать доступ к бета-тестам", status: 403 };
  }
  const entries = Object.entries(opts.features);
  if (entries.length === 0) {
    return { ok: false, error: "Не указаны разделы", status: 400 };
  }
  for (const [key] of entries) {
    if (!isBetaFeatureKey(key)) {
      return { ok: false, error: `Неизвестный бета-раздел: ${key}`, status: 400 };
    }
  }

  const { prisma } = await import("./prisma");
  const target = await prisma.user.findFirst({
    where: { id: opts.targetUserId, deletedAt: null },
    select: { id: true },
  });
  if (!target) return { ok: false, error: "Сотрудник не найден", status: 404 };

  let canvasChanged = false;
  for (const [key, raw] of entries) {
    const feature = key as BetaFeatureKey;
    const granted = Boolean(raw);
    const existing = await prisma.userBetaAccess.findUnique({
      where: { userId_feature: { userId: target.id, feature } },
      select: { granted: true },
    });
    if (existing?.granted === granted) continue;
    await prisma.userBetaAccess.upsert({
      where: { userId_feature: { userId: target.id, feature } },
      create: {
        userId: target.id,
        feature,
        granted,
        grantedById: opts.actor.id,
      },
      update: {
        granted,
        grantedById: opts.actor.id,
        grantedAt: new Date(),
      },
    });
    await audit({
      userId: opts.actor.id,
      action: granted ? "user.beta.grant" : "user.beta.revoke",
      entity: "User",
      entityId: target.id,
      details: feature,
      ip: opts.ip,
    });
    if (feature === "canvas") canvasChanged = true;
  }

  if (canvasChanged) {
    const { revokeCanvasAccessSoon } = await import("./canvas-revoke");
    revokeCanvasAccessSoon({ userId: target.id });
  }
  return { ok: true, values: await listBetaFeatureState(target.id) };
}
