import { test } from "node:test";
import assert from "node:assert/strict";
import { coreActions } from "./core-actions";
import { listActions, registerAction, searchActions } from "./actions-search";

const calls: string[] = [];
const host = {
  tool: (id: string) => calls.push(`tool:${id}`),
  exportAs: (k: string) => calls.push(`export:${k}`),
  present: () => calls.push("present"),
  comments: () => calls.push("comments"),
  resources: () => calls.push("resources"),
  devMode: () => calls.push("dev"),
  readOnly: false,
};

test("QA Ctrl+K: палитра не пустая — команды ядра регистрируются и ищутся", () => {
  const items = coreActions(host);
  assert.ok(items.length >= 15);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length, "id уникальны");
  const offs = items.map((i) => registerAction(i));
  try {
    assert.ok(listActions().length >= items.length);
    const pdf = searchActions(listActions(), "pdf");
    assert.ok(pdf.some((i) => i.id === "core-export-pdf"));
    pdf.find((i) => i.id === "core-export-pdf")?.run?.();
    assert.deepEqual(calls.at(-1), "export:pdf");
    assert.ok(searchActions(listActions(), "срез").some((i) => i.id === "core-tool-slice"));
  } finally {
    offs.forEach((off) => off());
  }
});

test("только чтение: без инструментов рисования, экспорт и показ остаются", () => {
  const items = coreActions({ ...host, readOnly: true });
  assert.ok(!items.some((i) => i.id.startsWith("core-tool-")));
  assert.ok(items.some((i) => i.id === "core-export-svg"));
  assert.ok(items.some((i) => i.id === "core-present"));
});

test("QA «Плагины ›»: подменю правого меню наполняется плагинами и не серое", async () => {
  const { registerMenuAction, extensionFlags, invokeExtension } = await import("@/lib/canvas-design/layers-vector/menu");
  const { PLUGIN_META } = await import("@/lib/canvas-design/plugins/catalog");
  const opened: string[] = [];
  const offs = PLUGIN_META.map((p) => registerMenuAction(`plugin:${p.id}`, () => opened.push(p.id), p.name));
  try {
    const flags = extensionFlags();
    assert.equal(flags.plugins.length, PLUGIN_META.length);
    assert.ok(flags.plugins.every((p) => p.label && p.label !== "Плагин"));
    invokeExtension(`plugin:${PLUGIN_META[0].id}`, []);
    assert.deepEqual(opened, [PLUGIN_META[0].id]);
  } finally {
    offs.forEach((off) => off());
  }
  assert.equal(extensionFlags().plugins.length, 0);
});
