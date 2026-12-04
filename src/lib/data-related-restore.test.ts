import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  RELATED_RESTORE_DISABLED_MESSAGE,
  RESTORE_INACTIVE_MESSAGE,
  RESTORE_NO_VIEW_MESSAGE,
  RESTORE_NO_WRITE_MESSAGE,
  RESTORE_SUPERADMIN_ONLY_MESSAGE,
  relatedRestoreEnabled,
  relatedRestoreScope,
  restoreAccess,
} from "./data-related-restore";
import { ROLE_PRESETS } from "./permissions";
import { writeDenied } from "./restore-v2/access-fs";
import { markDenied, resolvePicks, type RestoreRow } from "./restore-v2/match";

test("флаг DATA_RELATED_RESTORE по умолчанию выключен", () => {
  assert.equal(relatedRestoreEnabled({}), false);
  assert.equal(relatedRestoreEnabled({ DATA_RELATED_RESTORE: "" }), false);
  assert.equal(relatedRestoreEnabled({ DATA_RELATED_RESTORE: "0" }), false);
  assert.equal(relatedRestoreEnabled({ DATA_RELATED_RESTORE: "true" }), false);
  assert.equal(relatedRestoreEnabled({ DATA_RELATED_RESTORE: "1" }), true);
  assert.equal(relatedRestoreEnabled({ DATA_RELATED_RESTORE: " 1 " }), true);
});

test("текст 403 — как согласовано", () => {
  assert.equal(
    RELATED_RESTORE_DISABLED_MESSAGE,
    "Возврат архива временно отключён: готовится безопасная версия с проверкой изменений и сохранением старых версий",
  );
});

test("route chunk: relatedRestore=1 закрыт restoreAccess (флаг, круг, data.work, активная учётка) до записи кусков, дальше только превью v2", () => {
  const src = readFileSync(new URL("../app/api/data/chunk/route.ts", import.meta.url), "utf8");
  const gate = src.indexOf("restoreAccess(session.user)");
  assert.ok(gate > 0, "проверка доступа есть");
  assert.ok(gate < src.indexOf("await mkdir("), "проверка до записи кусков");
  assert.match(src, /if \(!acc\.apply\) return NextResponse\.json\(\{ error: acc\.reason/);
  assert.match(src, /status: 403/);
  assert.match(src, /previewRestore\(/);
  assert.doesNotMatch(src, /restoreRelatedArchive\(/);
});

test("route related-restore: GET — acc.view, POST (apply/cancel/version-restore) — acc.apply до любых действий", () => {
  const src = readFileSync(new URL("../app/api/data/related-restore/route.ts", import.meta.url), "utf8");
  const posts = src.slice(src.indexOf("export async function POST"));
  assert.ok(posts.indexOf("if (!acc.apply)") > 0 && posts.indexOf("if (!acc.apply)") < posts.indexOf("startApply("));
  assert.ok(posts.indexOf("if (!acc.apply)") < posts.indexOf("restoreVersion("));
  const gets = src.slice(src.indexOf("export async function GET"), src.indexOf("export async function POST"));
  assert.match(gets, /if \(!acc\.view\)/);
  assert.ok(gets.indexOf("if (!acc.view)") < gets.indexOf("listRuns("));
});

test("панель: активная кнопка и модалка только при restoreCanApply, иначе неактивная с пояснением", () => {
  const src = readFileSync(new URL("../app/(office)/data/BlendLinksPanel.tsx", import.meta.url), "utf8");
  assert.match(src, /restoreEnabled && restoreCanApply \?/);
  assert.match(src, /restore && restoreEnabled && restoreCanApply \?/);
  assert.match(src, /disabled title=\{restoreReason\}/);
  const page = readFileSync(new URL("../app/(office)/data/view/page.tsx", import.meta.url), "utf8");
  assert.match(page, /restoreAccess\(user\)/);
});

test("server: право записи проверяется по каждому пути в превью, на применении и при возврате версии", () => {
  const src = readFileSync(new URL("./restore-v2/server.ts", import.meta.url), "utf8");
  assert.match(src, /markDenied\(planned/);
  const apply = src.slice(src.indexOf("export async function startApply"));
  assert.ok(apply.indexOf("assertWritable(opts.user") > 0 && apply.indexOf("assertWritable(opts.user") < apply.indexOf("takeLock("));
  const run = src.slice(src.indexOf("async function runApply"));
  assert.ok(run.indexOf("assertWritable(user") < run.indexOf("applySteps("));
  const ver = src.slice(src.indexOf("export async function restoreVersion"));
  assert.ok(ver.indexOf("assertWritable(user") > 0 && ver.indexOf("assertWritable(user") < ver.indexOf("atomicPlace("));
});

// ---- Матрица прав ----
const ON_ALL = { DATA_RELATED_RESTORE: "1", DATA_RELATED_RESTORE_SCOPE: "all" };
const ON_SA = { DATA_RELATED_RESTORE: "1" };
const u = (roleCode: string, extra: Partial<{ status: string; readOnly: boolean; perms: string[] }> = {}) => ({
  roleCode,
  permissions: extra.perms ?? [...(ROLE_PRESETS[roleCode] || [])],
  status: extra.status ?? "active",
  suspension: extra.readOnly ? { readOnly: true } : null,
});

test("scope: по умолчанию superadmin, «all» только явно", () => {
  assert.equal(relatedRestoreScope({}), "superadmin");
  assert.equal(relatedRestoreScope({ DATA_RELATED_RESTORE_SCOPE: "" }), "superadmin");
  assert.equal(relatedRestoreScope({ DATA_RELATED_RESTORE_SCOPE: "superadmin" }), "superadmin");
  assert.equal(relatedRestoreScope({ DATA_RELATED_RESTORE_SCOPE: "everyone" }), "superadmin");
  assert.equal(relatedRestoreScope({ DATA_RELATED_RESTORE_SCOPE: " ALL " }), "all");
});

test("матрица: флаг выключен — никому, включая суперадмина", () => {
  for (const r of ["superadmin", "admin", "remote", "employee"]) {
    const a = restoreAccess(u(r), { DATA_RELATED_RESTORE_SCOPE: "all" });
    assert.deepEqual([a.enabled, a.view, a.apply, a.reason], [false, false, false, RELATED_RESTORE_DISABLED_MESSAGE], r);
  }
});

test("матрица scope=all: суперадмин, сотрудник с записью, только просмотр, без Data, уволенный, read-only отстранение", () => {
  const sa = restoreAccess(u("superadmin"), ON_ALL);
  assert.deepEqual([sa.view, sa.apply, sa.reason], [true, true, ""]);
  for (const r of ["admin", "manager", "sublead", "remote"]) {
    const a = restoreAccess(u(r), ON_ALL);
    assert.deepEqual([a.view, a.apply], [true, true], r);
  }
  const viewer = restoreAccess(u("employee"), ON_ALL);
  assert.deepEqual([viewer.view, viewer.apply, viewer.reason], [true, false, RESTORE_NO_WRITE_MESSAGE]);
  for (const r of ["accountant", "aho"]) {
    const a = restoreAccess(u(r), ON_ALL);
    assert.deepEqual([a.view, a.apply, a.reason], [false, false, RESTORE_NO_VIEW_MESSAGE], r);
  }
  for (const status of ["dismissed", "blocked", ""]) {
    for (const r of ["superadmin", "admin", "remote"]) {
      const a = restoreAccess(u(r, { status }), ON_ALL);
      assert.deepEqual([a.view, a.apply, a.reason], [false, false, RESTORE_INACTIVE_MESSAGE], `${r}/${status}`);
    }
  }
  const ro = restoreAccess(u("remote", { readOnly: true, perms: ["data.view"] }), ON_ALL);
  assert.deepEqual([ro.view, ro.apply], [true, false]);
  assert.equal(restoreAccess(null, ON_ALL).apply, false);
});

test("матрица scope=superadmin (по умолчанию): только суперадмин, остальным — понятный отказ", () => {
  const sa = restoreAccess(u("superadmin"), ON_SA);
  assert.deepEqual([sa.view, sa.apply, sa.scope], [true, true, "superadmin"]);
  for (const r of ["admin", "manager", "sublead", "remote", "employee"]) {
    const a = restoreAccess(u(r), ON_SA);
    assert.deepEqual([a.view, a.apply, a.reason], [false, false, RESTORE_SUPERADMIN_ONLY_MESSAGE], r);
  }
  assert.equal(restoreAccess(u("superadmin", { status: "dismissed" }), ON_SA).apply, false);
  // Суперадмин в read-only отстранении — не возвращает.
  assert.equal(restoreAccess(u("superadmin", { readOnly: true, perms: ["data.view"] }), ON_SA).apply, false);
});

test("writeDenied: путь в Data, служебные папки, закрытая на запись папка и файл только для чтения", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "vd-acl-"));
  mkdirSync(path.join(root, "Open/Sub"), { recursive: true });
  mkdirSync(path.join(root, "Locked"), { recursive: true });
  writeFileSync(path.join(root, "Open/a.blend"), "x");
  writeFileSync(path.join(root, "Open/ro.blend"), "x");
  writeFileSync(path.join(root, "Locked/b.blend"), "x");
  chmodSync(path.join(root, "Open/ro.blend"), 0o444);
  chmodSync(path.join(root, "Locked"), 0o555);
  try {
    assert.equal(await writeDenied(root, "Open/a.blend"), null);
    assert.equal(await writeDenied(root, "Open/new.blend"), null);
    assert.equal(await writeDenied(root, "Open/Sub/Deep/new.png"), null, "новая папка внутри открытой");
    assert.match(String(await writeDenied(root, "Open/ro.blend")), /только для чтения/);
    assert.match(String(await writeDenied(root, "Locked/b.blend")), /папка Locked закрыта для записи/);
    assert.match(String(await writeDenied(root, "Locked/new/x.png")), /закрыта для записи/);
    assert.match(String(await writeDenied(root, ".vd-versions/x")), /служебная/);
    assert.match(String(await writeDenied(root, "Open/a.blend/x")), /файл вместо папки/);
  } finally {
    chmodSync(path.join(root, "Locked"), 0o755);
  }
});

test("markDenied: заменит/добавит без права → «нет права записи», снята галочка; resolvePicks не применяет; конфликт — без закрытых кандидатов", () => {
  const row = (id: string, action: RestoreRow["action"], target: string, candidates?: string[]): RestoreRow => ({
    id, archRel: `${id}.blend`, name: `${id}.blend`, size: 1, sha256: "s", action, match: "path", target, candidates, checked: action !== "conflict",
  });
  const rows = [
    row("a", "replace", "Open/a.blend"),
    row("b", "replace", "Locked/b.blend"),
    row("c", "add", "Locked/c.blend"),
    row("d", "conflict", "", ["Open/d.blend", "Locked/d.blend"]),
    row("e", "conflict", "", ["Locked/e.blend", "Locked/x/e.blend"]),
    row("f", "unchanged", "Locked/f.blend"),
  ];
  const out = markDenied(rows, (rel) => (rel.startsWith("Locked/") ? "нет права записи: папка Locked закрыта для записи" : null));
  const by = Object.fromEntries(out.map((r) => [r.id, r]));
  assert.equal(by.a.action, "replace");
  assert.deepEqual([by.b.action, by.b.checked], ["denied", false]);
  assert.match(String(by.b.note), /нет права записи/);
  assert.equal(by.c.action, "denied");
  assert.deepEqual([by.d.action, by.d.candidates], ["conflict", ["Open/d.blend"]]);
  assert.equal(by.e.action, "denied");
  assert.equal(by.f.action, "unchanged");
  const { steps, errors } = resolvePicks(out, [{ id: "b", apply: true }, { id: "a", apply: true }], () => "file", (s) => s);
  assert.deepEqual(steps.map((s) => s.id), ["a"]);
  assert.match(errors.join(";"), /b\.blend: нет права записи/);
});
