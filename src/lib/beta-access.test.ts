import assert from "node:assert/strict";
import { after, test } from "node:test";
import { isAllowedUser, parseAllowIds } from "./access-allowlist";
import {
  BETA_FEATURES,
  canManageBetaAccess,
  envAllowsFeature,
  hasBetaAccess,
  isBetaFeatureKey,
  isBetaGranted,
  listBetaFeatureState,
  setBetaLookupForTests,
  setUserBetaFeatures,
} from "./beta-access";
import { canvasAccess } from "./canvas";
import { canUseWorkBoard, workBoardUserAllowed } from "./work-board";
import type { SessionUser } from "./types";

const MAX = "cmtcq53gj000n12e03x8a9skx";
const OTHER = "cmother0000000000000000a";
const su = (p: Partial<SessionUser>) =>
  ({ id: OTHER, roleCode: "employee", permissions: [], ...p }) as unknown as SessionUser;

const rows = new Map<string, boolean>();
const keyOf = (userId: string, feature: string) => `${userId}:${feature}`;

function memoryLookup(userId: string, feature: "canvas" | "work_board") {
  const k = keyOf(userId, feature);
  return rows.has(k) ? rows.get(k)! : null;
}

after(() => {
  setBetaLookupForTests("prisma");
  delete process.env.CANVAS_ALLOW_USER_IDS;
  delete process.env.WORK_BOARD_ALLOW_USER_IDS;
  delete process.env.CANVAS;
  delete process.env.WORK_BOARD;
  delete process.env.CANVAS_SUPERADMIN_ONLY;
});

test("реестр: ключи и русские названия, проверка ключа", () => {
  assert.deepEqual(
    BETA_FEATURES.map((f) => [f.key, f.label]),
    [
      ["canvas", "Холст"],
      ["work_board", "Доска задач"],
    ],
  );
  assert.equal(isBetaFeatureKey("canvas"), true);
  assert.equal(isBetaFeatureKey("work_board"), true);
  assert.equal(isBetaFeatureKey("bg_remove"), false);
});

test("envAllowsFeature и parseAllowIds согласованы", () => {
  process.env.CANVAS_ALLOW_USER_IDS = ` ${MAX}, bad-id;; ${OTHER}`;
  delete process.env.WORK_BOARD_ALLOW_USER_IDS;
  assert.equal(envAllowsFeature("canvas", MAX), true);
  assert.equal(isAllowedUser("CANVAS_ALLOW_USER_IDS", MAX), true);
  assert.equal(envAllowsFeature("work_board", MAX), false);
  assert.equal(parseAllowIds(process.env.CANVAS_ALLOW_USER_IDS).has(OTHER), true);
  delete process.env.CANVAS_ALLOW_USER_IDS;
});

test("суперадмин всегда проходит, даже без env и БД", async () => {
  setBetaLookupForTests("empty");
  delete process.env.CANVAS_ALLOW_USER_IDS;
  delete process.env.WORK_BOARD_ALLOW_USER_IDS;
  const admin = su({ id: MAX, roleCode: "superadmin" });
  assert.equal(await hasBetaAccess(admin, "canvas"), true);
  assert.equal(await hasBetaAccess(admin, "work_board"), true);
  assert.equal(await isBetaGranted(admin.id, "canvas"), false, "у самого id без записи и env точечного доступа нет");
});

test("сотрудник: env даёт доступ, пока нет записи в БД", async () => {
  setBetaLookupForTests("empty");
  process.env.CANVAS_ALLOW_USER_IDS = MAX;
  process.env.WORK_BOARD_ALLOW_USER_IDS = MAX;
  process.env.CANVAS = "1";
  process.env.CANVAS_SUPERADMIN_ONLY = "1";
  process.env.WORK_BOARD = "1";
  const user = su({ id: MAX });
  assert.equal(await isBetaGranted(MAX, "canvas"), true);
  assert.equal(await isBetaGranted(MAX, "work_board"), true);
  assert.equal(await hasBetaAccess(user, "canvas"), true);
  assert.equal(await workBoardUserAllowed(user), true);
  assert.equal(await canUseWorkBoard(user), true);
  assert.deepEqual(await canvasAccess(user), { view: true, edit: true, manage: false });
  assert.equal(await hasBetaAccess(su({ id: OTHER }), "canvas"), false);
});

test("конфликт с env: granted=false в БД перекрывает список, доступ реально пропадает", async () => {
  rows.clear();
  rows.set(keyOf(MAX, "canvas"), false);
  rows.set(keyOf(MAX, "work_board"), false);
  setBetaLookupForTests(memoryLookup);
  process.env.CANVAS_ALLOW_USER_IDS = MAX;
  process.env.WORK_BOARD_ALLOW_USER_IDS = MAX;
  process.env.CANVAS = "1";
  process.env.CANVAS_SUPERADMIN_ONLY = "1";
  process.env.WORK_BOARD = "1";
  const user = su({ id: MAX });
  assert.equal(await isBetaGranted(MAX, "canvas"), false);
  assert.equal(await hasBetaAccess(user, "canvas"), false);
  assert.equal(await hasBetaAccess(user, "work_board"), false);
  assert.equal(await canUseWorkBoard(user), false);
  assert.deepEqual(await canvasAccess(user), { view: false, edit: false, manage: false });
  const states = await listBetaFeatureState(MAX);
  assert.equal(states.find((s) => s.key === "canvas")?.source, "revoked");
  assert.equal(states.find((s) => s.key === "canvas")?.checked, false);
});

test("запись granted=true в БД даёт доступ без env", async () => {
  rows.clear();
  rows.set(keyOf(MAX, "canvas"), true);
  setBetaLookupForTests(memoryLookup);
  delete process.env.CANVAS_ALLOW_USER_IDS;
  delete process.env.WORK_BOARD_ALLOW_USER_IDS;
  process.env.CANVAS = "1";
  process.env.CANVAS_SUPERADMIN_ONLY = "1";
  process.env.WORK_BOARD = "1";
  const user = su({ id: MAX });
  assert.equal(await hasBetaAccess(user, "canvas"), true);
  assert.deepEqual(await canvasAccess(user), { view: true, edit: true, manage: false });
  assert.equal(await canUseWorkBoard(user), false, "доска отдельно");
  rows.set(keyOf(MAX, "work_board"), true);
  assert.equal(await canUseWorkBoard(user), true);
});

test("суперадмин выдаёт и снимает; не-суперадмин — 403, роль не проверяем как основание", async () => {
  const denied = await setUserBetaFeatures({
    actor: { id: OTHER, roleCode: "employee" },
    targetUserId: MAX,
    features: { canvas: true },
  });
  assert.equal(denied.ok, false);
  if (!denied.ok) {
    assert.equal(denied.status, 403);
    assert.match(denied.error, /суперадмин/i);
  }
  const alsoDenied = await setUserBetaFeatures({
    actor: { id: OTHER, roleCode: "admin" },
    targetUserId: MAX,
    features: { canvas: true },
  });
  assert.equal(alsoDenied.ok, false);
  if (!alsoDenied.ok) assert.equal(alsoDenied.status, 403);
  assert.equal(canManageBetaAccess({ roleCode: "superadmin" }), true);
  assert.equal(canManageBetaAccess({ roleCode: "employee" }), false);
  assert.equal(canManageBetaAccess({ roleCode: "admin" }), false);
});

test("неизвестный ключ фичи — 400", async () => {
  const res = await setUserBetaFeatures({
    actor: { id: MAX, roleCode: "superadmin" },
    targetUserId: OTHER,
    features: { bg_remove: true },
  });
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.status, 400);
});

test("флаги CANVAS/WORK_BOARD по-прежнему выключают раздел целиком", async () => {
  rows.clear();
  rows.set(keyOf(MAX, "canvas"), true);
  rows.set(keyOf(MAX, "work_board"), true);
  setBetaLookupForTests(memoryLookup);
  process.env.CANVAS = "0";
  process.env.WORK_BOARD = "0";
  const user = su({ id: MAX });
  assert.equal(await hasBetaAccess(user, "canvas"), true, "грант есть, но флаг раздела выключает UI/API");
  assert.deepEqual(await canvasAccess(user), { view: false, edit: false, manage: false });
  assert.equal(await canUseWorkBoard(user), false);
});
