import assert from "node:assert/strict";
import { test } from "node:test";
import { isAllowedUser, parseAllowIds } from "./access-allowlist";
import { setBetaLookupForTests } from "./beta-access";
import { canUseWorkBoard, workBoardUserAllowed } from "./work-board";
import { canvasAccess } from "./canvas";
import type { SessionUser } from "./types";

setBetaLookupForTests("empty");

const MAX = "cmtcq53gj000n12e03x8a9skx";
const su = (p: Partial<SessionUser>) => ({ id: "cmother0000000000000000a", roleCode: "employee", permissions: [], ...p }) as unknown as SessionUser;

test("parseAllowIds: запятые/пробелы, мусор отбрасывается", () => {
  assert.deepEqual([...parseAllowIds(` ${MAX}, bad-id;;x , ${MAX}`)], [MAX]);
  assert.equal(parseAllowIds(undefined).size, 0);
  assert.equal(parseAllowIds("").size, 0);
});

test("доска: суперадмин всегда, остальные только из WORK_BOARD_ALLOW_USER_IDS", async () => {
  process.env.WORK_BOARD = "1"; delete process.env.WORK_BOARD_ALLOW_USER_IDS;
  assert.equal(await canUseWorkBoard(su({ roleCode: "superadmin" })), true);
  assert.equal(await canUseWorkBoard(su({ id: MAX })), false);
  process.env.WORK_BOARD_ALLOW_USER_IDS = MAX;
  assert.equal(await canUseWorkBoard(su({ id: MAX })), true);
  assert.equal(await workBoardUserAllowed(su({})), false);
  assert.equal(await canUseWorkBoard(su({ id: MAX, roleCode: "admin" })), true);
  process.env.WORK_BOARD = "0";
  assert.equal(await canUseWorkBoard(su({ id: MAX })), false);
  delete process.env.WORK_BOARD_ALLOW_USER_IDS;
});

test("Холст: allowlist даёт view+edit без manage, остальным пусто; флаг CANVAS обязателен", async () => {
  process.env.CANVAS = "1"; delete process.env.CANVAS_SUPERADMIN_ONLY; delete process.env.CANVAS_ALLOW_USER_IDS;
  assert.deepEqual(await canvasAccess(su({ id: MAX })), { view: false, edit: false, manage: false });
  process.env.CANVAS_ALLOW_USER_IDS = MAX;
  assert.deepEqual(await canvasAccess(su({ id: MAX })), { view: true, edit: true, manage: false });
  assert.deepEqual(await canvasAccess(su({})), { view: false, edit: false, manage: false });
  assert.equal(isAllowedUser("WORK_BOARD_ALLOW_USER_IDS", MAX), false, "списки независимы");
  process.env.CANVAS = "0";
  assert.deepEqual(await canvasAccess(su({ id: MAX })), { view: false, edit: false, manage: false });
  delete process.env.CANVAS_ALLOW_USER_IDS; delete process.env.CANVAS;
});
