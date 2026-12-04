import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseRemoteLogFilters,
  remoteLogWhere,
  resolveRemoteLogActions,
  REMOTE_ACTION_GROUPS,
  REMOTE_ACTION_LABEL,
  REMOTE_ARCHIVE_WORK_ACTION,
  REMOTE_FILTER_LABEL,
  REMOTE_LOG_LIMIT,
} from "./remote-log";

const ARCHIVE_CODES = [
  "data.related.zip",
  "data.file.put",
  "data.related.restore",
  "data.related.restore.preview",
] as const;

test("лимит журнала прежний", () => {
  assert.equal(REMOTE_LOG_LIMIT, 5000);
});

test("пункт «Работа с архивом Data» объединяет zip, put, restore и preview", () => {
  assert.equal(REMOTE_FILTER_LABEL[REMOTE_ARCHIVE_WORK_ACTION], "Работа с архивом Data");
  assert.deepEqual(REMOTE_ACTION_GROUPS[REMOTE_ARCHIVE_WORK_ACTION], [...ARCHIVE_CODES]);
  assert.deepEqual(resolveRemoteLogActions("data.archive.work"), [...ARCHIVE_CODES]);
  assert.equal(REMOTE_ACTION_LABEL[REMOTE_ARCHIVE_WORK_ACTION], undefined);
});

test("старые пункты фильтра не сломаны: подписи и точный код", () => {
  assert.equal(REMOTE_ACTION_LABEL["data.related.zip"], "Скачал связанные файлы Data");
  assert.equal(REMOTE_ACTION_LABEL["data.file.put"], "Записал файл в Data");
  assert.equal(REMOTE_ACTION_LABEL["data.related.restore"], "Вернул архив связанных Data");
  assert.equal(REMOTE_ACTION_LABEL["data.related.restore.preview"], "Загрузил архив связанных Data на превью");
  assert.equal(REMOTE_ACTION_LABEL["data.related.version.restore"], "Вернул версию файла Data");
  assert.deepEqual(resolveRemoteLogActions("data.related.restore"), ["data.related.restore"]);
  assert.deepEqual(resolveRemoteLogActions("data.file.put"), ["data.file.put"]);
  assert.deepEqual(resolveRemoteLogActions("data.related.zip"), ["data.related.zip"]);
  const where = remoteLogWhere({ action: "data.related.restore" });
  const and = where.AND as object[];
  assert.deepEqual(and[2], { action: "data.related.restore" });
});

test("неизвестный код действия отбрасывается", () => {
  assert.deepEqual(resolveRemoteLogActions("no.such"), []);
  assert.equal(parseRemoteLogFilters({ action: "no.such" }).action, "");
  const where = remoteLogWhere({ action: "no.such" });
  const and = where.AND as object[];
  assert.deepEqual(and[2], {});
});

test("parseRemoteLogFilters принимает групповой и старые коды", () => {
  assert.equal(parseRemoteLogFilters({ action: "data.archive.work" }).action, "data.archive.work");
  assert.equal(parseRemoteLogFilters({ action: "data.related.zip" }).action, "data.related.zip");
  assert.equal(parseRemoteLogFilters({ action: "  data.file.put  " }).action, "data.file.put");
});

test("remoteLogWhere для группы — action.in из четырёх кодов, роль remote, без подмены одиночных", () => {
  const where = remoteLogWhere({ action: "data.archive.work" });
  const and = where.AND as Record<string, unknown>[];
  assert.deepEqual(and[0], { user: { role: { code: "remote" } } });
  assert.deepEqual(and[2], { action: { in: [...ARCHIVE_CODES] } });
});

test("фильтр по сотруднику и группе сочетаются", () => {
  const where = remoteLogWhere({ userId: "user-1", action: "data.archive.work" });
  const and = where.AND as Record<string, unknown>[];
  assert.deepEqual(and[1], { userId: "user-1" });
  assert.deepEqual(and[2], { action: { in: [...ARCHIVE_CODES] } });
});

test("поиск по подписи группы раскрывает те же коды, а не фиктивный ключ", () => {
  const where = remoteLogWhere({ q: "работа с архивом" });
  const and = where.AND as Record<string, unknown>[];
  const or = (and[3] as { OR: object[] }).OR;
  const group = or.filter((x) => JSON.stringify(x).includes('"in"'));
  assert.ok(group.some((x) => JSON.stringify(x) === JSON.stringify({ action: { in: [...ARCHIVE_CODES] } })));
  assert.ok(!or.some((x) => JSON.stringify(x).includes("data.archive.work")));
});

test("поиск по старой подписи «Вернул архив связанных Data» даёт точный код", () => {
  const where = remoteLogWhere({ q: "Вернул архив связанных Data" });
  const and = where.AND as Record<string, unknown>[];
  const or = (and[3] as { OR: object[] }).OR;
  assert.ok(or.some((x) => JSON.stringify(x) === JSON.stringify({ action: "data.related.restore" })));
});

test("выпадающий список журнала берёт REMOTE_FILTER_LABEL, строки таблицы — REMOTE_ACTION_LABEL", () => {
  const page = readFileSync(new URL("../app/(office)/admin/remote-log/page.tsx", import.meta.url), "utf8");
  assert.match(page, /Object\.entries\(REMOTE_FILTER_LABEL\)\.map/);
  assert.doesNotMatch(page, /Object\.entries\(REMOTE_ACTION_LABEL\)\.map/);
  assert.match(page, /REMOTE_ACTION_LABEL\[r\.action\]/);
  const route = readFileSync(new URL("../app/api/admin/remote-log/route.ts", import.meta.url), "utf8");
  assert.match(route, /REMOTE_FILTER_LABEL\[action\]/);
  assert.match(route, /REMOTE_ACTION_LABEL\[r\.action\]/);
});
