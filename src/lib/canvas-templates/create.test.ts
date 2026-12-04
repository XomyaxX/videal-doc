/**
 * Волна 5, п.52: «Создать из шаблона» на настоящей SQLite (временная БД, prisma db push) — те же функции, что зовёт
 * POST /api/canvas: resolveTemplateCreate → templateSeed → createCanvasFile. Права — как у любого нового холста.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import * as Y from "yjs";

const dir = mkdtempSync(path.join(process.env.MATRIX_TMP || tmpdir(), "canvas-tpl-"));
process.env.DATABASE_URL = `file:${dir}/t.db`;
process.env.FILE_ROOT = path.join(dir, "files");
process.env.CANVAS = "1";
process.env.CANVAS_SUPERADMIN_ONLY = "1";
process.env.CANVAS_ALLOW_USER_IDS = "cmt0000000000000000ownr,cmt0000000000000000strg";
delete process.env.CANVAS_WS_SECRET;

let canvas: typeof import("../canvas");
let prisma: typeof import("../prisma").prisma;
let seed: typeof import("./seed");
const U: Record<string, import("../types").SessionUser> = {};

before(async () => {
  execFileSync(path.join(process.cwd(), "node_modules/.bin/prisma"), ["db", "push", "--skip-generate", "--accept-data-loss"], { env: { ...process.env }, stdio: "ignore" });
  prisma = (await import("../prisma")).prisma;
  canvas = await import("../canvas");
  seed = await import("./seed");
  const auth = await import("../auth");
  await prisma.role.create({ data: { id: "r-emp", code: "employee", name: "Сотрудник", permissions: JSON.stringify(["canvas.view", "canvas.edit"]) } });
  await prisma.department.create({ data: { id: "d1", name: "Отдел 1" } });
  for (const [id, last] of [["cmt0000000000000000ownr", "Автор"], ["cmt0000000000000000strg", "Посторонний"]]) {
    await prisma.user.create({ data: { id, login: id, passwordHash: "x", lastName: last, firstName: "Тест", roleId: "r-emp", departmentId: "d1", mustChangePassword: false } });
    U[id] = (await auth.sessionUserById(id))!;
  }
});

after(async () => {
  await prisma?.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

async function createFrom(templateId: string | null, kind?: "board" | "design", title?: string) {
  const pick = seed.resolveTemplateCreate({ templateId, kind, title });
  assert.ok(pick.ok);
  if (!pick.ok) throw new Error();
  return canvas.createCanvasFile(U.cmt0000000000000000ownr, { title: pick.title, kind: pick.kind, templateId: pick.tpl?.id ?? null }, "127.0.0.1", pick.tpl ? seed.templateSeed(pick.tpl, pick.kind) : undefined);
}

test("мудборд из шаблона «Ретро»: сцена записана, счётчик объектов, имя шаблона, журнал с template:", async () => {
  const f = await createFrom("retro");
  assert.equal(f.title, "Ретро");
  assert.equal(f.kind, "board");
  const { doc } = await canvas.loadDoc(f.id);
  assert.ok(doc.elements.length > 10);
  assert.equal(doc.elements.filter((e) => e.type === "frame").length, 4);
  const row = await prisma.canvasFile.findUniqueOrThrow({ where: { id: f.id } });
  assert.equal(row.elementCount, doc.elements.length);
  assert.equal(row.visibility, "private");
  assert.equal(row.ownerId, "cmt0000000000000000ownr");
  const log = await prisma.auditLog.findFirst({ where: { entityId: f.id, action: "canvas.create" } });
  assert.match(String(log?.details), /template:retro/);
});

test("дизайн из шаблона «Раскадровка 16:9»: Y.Doc с 6 фреймами «Кадр N»", async () => {
  const f = await createFrom("storyboard-16x9", undefined, "Ролик для клиента");
  assert.equal(f.title, "Ролик для клиента");
  assert.equal(f.kind, "design");
  const row = await prisma.canvasFile.findUniqueOrThrow({ where: { id: f.id } });
  const doc = new Y.Doc();
  Y.applyUpdate(doc, await canvas.readBinFile(row.docPath));
  const names: string[] = [];
  doc.getMap<Y.Map<unknown>>("nodes").forEach((m) => {
    if (m.get("type") === "frame") names.push(String(m.get("name")));
  });
  assert.deepEqual(names.sort(), ["Кадр 1", "Кадр 2", "Кадр 3", "Кадр 4", "Кадр 5", "Кадр 6"]);
  assert.ok(row.elementCount > 6);
});

test("шаблон дизайна можно открыть мудбордом (kind важнее типа шаблона)", async () => {
  const f = await createFrom("client-presentation", "board");
  assert.equal(f.kind, "board");
  const { doc } = await canvas.loadDoc(f.id);
  assert.equal(doc.elements.filter((e) => e.type === "frame").length, 6);
});

test("права как у холста: новый файл приватный, постороннему — 404", async () => {
  const f = await createFrom("kanban");
  await assert.rejects(canvas.requireCanvasRole(U.cmt0000000000000000strg, f.id, "viewer"), (e: { status?: number }) => e.status === 404);
  const own = await canvas.requireCanvasRole(U.cmt0000000000000000ownr, f.id, "owner");
  assert.equal(own.role, "owner");
});

test("неизвестный шаблон — ошибка без создания; без шаблона — пустой холст как раньше", async () => {
  const before = await prisma.canvasFile.count();
  assert.deepEqual(seed.resolveTemplateCreate({ templateId: "../../etc/passwd" }), { ok: false, error: "Шаблон не найден" });
  assert.equal(await prisma.canvasFile.count(), before);
  const f = await createFrom(null);
  assert.equal(f.title, "Новый мудборд");
  const { doc } = await canvas.loadDoc(f.id);
  assert.equal(doc.elements.length, 0);
  const d = seed.resolveTemplateCreate({ kind: "design" });
  assert.ok(d.ok && d.title === "Новый дизайн" && d.tpl === null);
});
