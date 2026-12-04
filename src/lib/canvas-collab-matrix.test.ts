/**
 * Матрица прав Холста (п.4, 13.11) на настоящей SQLite: owner / editor / commenter / viewer / посторонний / canvas.manage
 * (+ сотрудник вне аллоулиста 51) × действия API (те же функции, что вызывают роуты после guard) + роль для ws-auth
 * сайдкара (viewer/commenter → readOnly). Режим как на 51: CANVAS_SUPERADMIN_ONLY=1, CANVAS_ALLOW_USER_IDS.
 * Каждый тест — своя временная БД (prisma db push), прод и общие файлы не трогаются.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const dir = mkdtempSync(path.join(process.env.MATRIX_TMP || tmpdir(), "canvas-matrix-"));
process.env.DATABASE_URL = `file:${dir}/m.db`;
process.env.FILE_ROOT = path.join(dir, "files");
process.env.CANVAS = "1";
process.env.CANVAS_SUPERADMIN_ONLY = "1";
process.env.CANVAS_ALLOW_USER_IDS = "cmt000000000000000owner,cmt000000000000000edtor,cmt000000000000000cmntr,cmt000000000000000viewr,cmt000000000000000strgr";
delete process.env.CANVAS_WS_SECRET; // revoke → no-op
delete process.env.CANVAS_COMMENT_PUSH;

type Mods = {
  prisma: typeof import("./prisma").prisma;
  auth: typeof import("./auth");
  canvas: typeof import("./canvas");
  comments: typeof import("./canvas-comments");
  sharing: typeof import("./canvas-sharing");
};
let m: Mods;
const U: Record<string, import("./types").SessionUser> = {};
let fileId = "";
let crmFileId = "";

before(async () => {
  execFileSync(path.join(process.cwd(), "node_modules/.bin/prisma"), ["db", "push", "--skip-generate", "--accept-data-loss"], {
    env: { ...process.env },
    stdio: "ignore",
  });
  m = {
    prisma: (await import("./prisma")).prisma,
    auth: await import("./auth"),
    canvas: await import("./canvas"),
    comments: await import("./canvas-comments"),
    sharing: await import("./canvas-sharing"),
  };
  const p = m.prisma;
  await p.role.create({ data: { id: "r-sa", code: "superadmin", name: "Суперадмин", permissions: "[]" } });
  await p.role.create({ data: { id: "r-emp", code: "employee", name: "Сотрудник", permissions: JSON.stringify(["canvas.view", "canvas.edit"]) } });
  await p.department.create({ data: { id: "d1", name: "Отдел 1" } });
  const mk = (id: string, roleId: string, last: string) =>
    p.user.create({ data: { id, login: id, passwordHash: "x", lastName: last, firstName: "Тест", roleId, departmentId: "d1", mustChangePassword: false } });
  await mk("cmt000000000000000owner", "r-emp", "Владелец");
  await mk("cmt000000000000000edtor", "r-emp", "Редактор");
  await mk("cmt000000000000000cmntr", "r-emp", "Комментатор");
  await mk("cmt000000000000000viewr", "r-emp", "Зритель");
  await mk("cmt000000000000000strgr", "r-emp", "Посторонний");
  await mk("cmt000000000000000outsi", "r-emp", "Внеаллоулиста");
  await mk("cmt000000000000000admin", "r-sa", "Суперадмин");
  for (const id of ["cmt000000000000000owner", "cmt000000000000000edtor", "cmt000000000000000cmntr", "cmt000000000000000viewr", "cmt000000000000000strgr", "cmt000000000000000outsi", "cmt000000000000000admin"]) U[id] = (await m.auth.sessionUserById(id))!;
  const f = await m.canvas.createCanvasFile(U["cmt000000000000000owner"], { title: "Мудборд владельца", kind: "board" } as never, "");
  fileId = f.id;
  await p.canvasMember.createMany({
    data: [
      { fileId, userId: "cmt000000000000000edtor", role: "editor" },
      { fileId, userId: "cmt000000000000000cmntr", role: "commenter" },
      { fileId, userId: "cmt000000000000000viewr", role: "viewer" },
    ],
  });
  // старый холст в режиме совместимости crm (видимость не меняется)
  const c = await m.canvas.createCanvasFile(U["cmt000000000000000owner"], { title: "Старый холст", kind: "board" } as never, "");
  crmFileId = c.id;
  await p.canvasFile.update({ where: { id: crmFileId }, data: { visibility: "crm" } });
});

after(async () => {
  await m?.prisma.$disconnect().catch(() => undefined);
  rmSync(dir, { recursive: true, force: true });
});

type Who = "owner" | "editor" | "commenter" | "viewer" | "stranger" | "manage" | "outside";
const WHO: Record<Who, string> = { owner: "cmt000000000000000owner", editor: "cmt000000000000000edtor", commenter: "cmt000000000000000cmntr", viewer: "cmt000000000000000viewr", stranger: "cmt000000000000000strgr", manage: "cmt000000000000000admin", outside: "cmt000000000000000outsi" };
const ALL = Object.keys(WHO) as Who[];

async function outcome(fn: () => Promise<unknown>): Promise<number> {
  try {
    await fn();
    return 200;
  } catch (e) {
    const s = (e as { status?: number }).status;
    if (typeof s === "number") return s;
    throw e;
  }
}

test("новый холст — private, отдел выключен (departmentRole viewer, visibility private)", async () => {
  const row = await m.prisma.canvasFile.findUniqueOrThrow({ where: { id: fileId } });
  assert.equal(row.visibility, "private");
  assert.equal(row.departmentRole, "viewer");
  assert.equal(row.linkAccess, "none");
});

test("роль на файл (страница, API, ws-auth): матрица", async () => {
  const expect: Record<Who, string | null> = { owner: "owner", editor: "editor", commenter: "commenter", viewer: "viewer", stranger: null, manage: "owner", outside: null };
  for (const w of ALL) assert.equal(await m.canvas.canvasRoleFor(U[WHO[w]], fileId), expect[w], w);
});

test("сайдкар: readOnly при подключении — viewer/commenter да, editor/owner нет, без роли — отказ", async () => {
  const READ_ONLY = new Set(["viewer", "commenter"]); // как READ_ONLY_ROLES в @videal-doc/canvas-realtime (server/auth)
  const expect: Record<Who, "rw" | "ro" | "deny"> = { owner: "rw", editor: "rw", commenter: "ro", viewer: "ro", stranger: "deny", manage: "rw", outside: "deny" };
  for (const w of ALL) {
    const r = await m.canvas.canvasRoleFor(U[WHO[w]], fileId);
    assert.equal(r ? (READ_ONLY.has(r) ? "ro" : "rw") : "deny", expect[w], w);
  }
});

test("API: просмотр (viewer+), правка документа (editor+), чужой приватный → 404", async () => {
  const need = async (w: Who, role: "viewer" | "editor" | "owner") => outcome(() => m.canvas.requireCanvasRole(U[WHO[w]], fileId, role, { ip: "t" }));
  const view: Record<Who, number> = { owner: 200, editor: 200, commenter: 200, viewer: 200, stranger: 404, manage: 200, outside: 404 };
  const edit: Record<Who, number> = { owner: 200, editor: 200, commenter: 403, viewer: 403, stranger: 404, manage: 200, outside: 404 };
  for (const w of ALL) {
    assert.equal(await need(w, "viewer"), view[w], `view ${w}`);
    assert.equal(await need(w, "editor"), edit[w], `edit ${w}`);
  }
});

test("canvas.manage на чужом приватном — запись canvas.admin.open в аудит", async () => {
  await m.prisma.auditLog.deleteMany({ where: { action: "canvas.admin.open" } });
  await m.canvas.requireCanvasRole(U["cmt000000000000000admin"], fileId, "viewer", { ip: "t", forceAudit: true });
  assert.equal(await m.prisma.auditLog.count({ where: { action: "canvas.admin.open", entityId: fileId, userId: "cmt000000000000000admin" } }), 1);
  await m.canvas.requireCanvasRole(U["cmt000000000000000owner"], fileId, "viewer", { ip: "t", forceAudit: true });
  assert.equal(await m.prisma.auditLog.count({ where: { action: "canvas.admin.open", entityId: fileId } }), 1, "владелец аудит admin.open не пишет");
});

test("комментарии: писать — commenter+, читать viewer, «Решено» — автор ветки/editor/owner", async () => {
  const add = (w: Who) => outcome(() => m.comments.addComment(U[WHO[w]], fileId, { body: `от ${w}` }, "t"));
  const exp: Record<Who, number> = { owner: 200, editor: 200, commenter: 200, viewer: 403, stranger: 404, manage: 200, outside: 404 };
  for (const w of ALL) assert.equal(await add(w), exp[w], `comment ${w}`);
  const own = await m.comments.addComment(U["cmt000000000000000owner"], fileId, { body: "ветка владельца" }, "t");
  const mine = await m.comments.addComment(U["cmt000000000000000cmntr"], fileId, { body: "моя ветка" }, "t");
  const resolve = (w: Who, id: string) => outcome(() => m.comments.updateComment(U[WHO[w]], fileId, id, { resolved: true }, "t"));
  assert.equal(await resolve("commenter", own.id), 403, "commenter не решает чужую ветку");
  assert.equal(await resolve("commenter", mine.id), 200, "commenter решает свою");
  assert.equal(await resolve("viewer", mine.id), 403);
  assert.equal(await resolve("editor", own.id), 200);
  assert.equal(await resolve("stranger", own.id), 404);
  // ответ в ветке, правка чужого — 403 даже для manage
  assert.equal(await outcome(() => m.comments.addComment(U["cmt000000000000000viewr"], fileId, { body: "ответ", threadId: own.id }, "t")), 403);
  assert.equal(await outcome(() => m.comments.addComment(U["cmt000000000000000cmntr"], fileId, { body: "ответ", threadId: own.id }, "t")), 200);
  assert.equal(await outcome(() => m.comments.updateComment(U["cmt000000000000000admin"], fileId, own.id, { body: "чужое" }, "t")), 403);
  const list = await m.comments.listComments(fileId);
  assert.ok(list.some((c) => c.threadId === own.id && c.id !== own.id), "ответ в ветке");
});

test("@упоминания: уведомление — колокольчик (Notification), без push; без доступа — только noAccess, роль не выдаётся", async () => {
  const before = await m.prisma.notification.count();
  const r = await m.comments.addComment(U["cmt000000000000000owner"], fileId, { body: "@Редактор @Посторонний посмотрите", mentions: ["cmt000000000000000edtor", "cmt000000000000000strgr", "cmt000000000000000owner", "nope"] }, "t");
  assert.deepEqual(r.mentions.notified, ["cmt000000000000000edtor"]);
  assert.deepEqual(r.mentions.noAccess.map((p) => p.id), ["cmt000000000000000strgr"]);
  assert.equal(await m.prisma.notification.count(), before + 1);
  const n = await m.prisma.notification.findFirstOrThrow({ where: { userId: "cmt000000000000000edtor" }, orderBy: { createdAt: "desc" } });
  assert.match(n.link, new RegExp(`^/canvas/${fileId}\\?comment=`));
  assert.equal(await m.canvas.canvasRoleFor(U["cmt000000000000000strgr"], fileId), null, "автодоступа нет");
  assert.equal(await m.prisma.canvasMember.count({ where: { fileId, userId: "cmt000000000000000strgr" } }), 0);
  // «добавить комментатором» — editor/owner, после добавления — отложенное уведомление
  assert.equal(await outcome(() => m.sharing.addMember(U["cmt000000000000000cmntr"], fileId, { userId: "cmt000000000000000strgr", role: "commenter" }, "t")), 403);
  const add = await m.sharing.addMember(U["cmt000000000000000owner"], fileId, { userId: "cmt000000000000000strgr", role: "commenter" }, "t");
  assert.equal(add.effectiveRole, "commenter");
  assert.ok(add.notifiedMentions >= 1);
  await m.sharing.removeMember(U["cmt000000000000000owner"], fileId, "cmt000000000000000strgr", "t");
});

test("«Поделиться»: участники — editor+ (не выше своей), видимость/отдел — только owner, корзина — owner", async () => {
  const addAs = (w: Who, role: "viewer" | "commenter" | "editor") => outcome(() => m.sharing.addMember(U[WHO[w]], fileId, { userId: "cmt000000000000000outsi", role }, "t"));
  assert.equal(await addAs("viewer", "viewer"), 403);
  assert.equal(await addAs("commenter", "viewer"), 403);
  assert.equal(await addAs("stranger", "viewer"), 404);
  assert.equal(await addAs("editor", "editor"), 200);
  await m.sharing.removeMember(U["cmt000000000000000owner"], fileId, "cmt000000000000000outsi", "t");
  const transfer = (w: Who) => outcome(() => m.sharing.transferOwnership(U[WHO[w]], fileId, "cmt000000000000000edtor", "t"));
  assert.equal(await transfer("editor"), 403, "редактор не может сделать другого владельцем");
  assert.equal(await transfer("commenter"), 403);
  assert.equal(await transfer("viewer"), 403);
  assert.equal(await transfer("stranger"), 404);
  const share = (w: Who) => outcome(() => m.sharing.updateSharing(U[WHO[w]], fileId, { visibility: "department", departmentRole: "commenter" }, "t"));
  assert.equal(await share("editor"), 403);
  assert.equal(await share("commenter"), 403);
  assert.equal(await share("stranger"), 404);
  assert.equal(await share("owner"), 200);
  // отдел: сотрудник отдела вне участников — только комментатор, правка через отдел не даётся
  await m.prisma.user.update({ where: { id: "cmt000000000000000strgr" }, data: { departmentId: "d1" } });
  assert.equal(await m.canvas.canvasRoleFor(U["cmt000000000000000strgr"], fileId), "commenter");
  assert.equal(await outcome(() => m.sharing.updateSharing(U["cmt000000000000000owner"], fileId, { visibility: "private" }, "t")), 200);
  assert.equal(await m.canvas.canvasRoleFor(U["cmt000000000000000strgr"], fileId), null);
  assert.equal(await outcome(() => m.sharing.updateSharing(U["cmt000000000000000owner"], fileId, { visibility: "crm" }, "t")), 400, "в crm новые не переводятся");
  const trash = (w: Who) => outcome(async () => m.canvas.trashCanvasFile(U[WHO[w]], await m.canvas.canvasAccess(U[WHO[w]]), fileId, "t"));
  assert.equal(await trash("editor"), 403);
  assert.equal(await trash("viewer"), 403);
});

test("старый холст (crm): видят все с доступом к разделу, как раньше; «сделать приватным» — только владелец", async () => {
  const exp: Record<Who, string | null> = { owner: "owner", editor: "editor", commenter: "editor", viewer: "editor", stranger: "editor", manage: "owner", outside: null };
  for (const w of ALL) assert.equal(await m.canvas.canvasRoleFor(U[WHO[w]], crmFileId), exp[w], w);
  const dto = await m.canvas.listCanvasFiles(U["cmt000000000000000strgr"], {});
  assert.ok(dto.some((f) => f.id === crmFileId), "в списке у постороннего — crm-холст");
  assert.ok(!dto.some((f) => f.id === fileId), "приватного в списке нет");
  assert.equal(await outcome(() => m.sharing.updateSharing(U["cmt000000000000000strgr"], crmFileId, { visibility: "private" }, "t")), 403);
  assert.equal(await outcome(() => m.sharing.updateSharing(U["cmt000000000000000owner"], crmFileId, { visibility: "private" }, "t")), 200);
  assert.equal(await m.canvas.canvasRoleFor(U["cmt000000000000000strgr"], crmFileId), null);
});
