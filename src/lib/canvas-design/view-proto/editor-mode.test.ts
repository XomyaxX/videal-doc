import assert from "node:assert/strict";
import { test } from "node:test";
import {
  devHotkey,
  devInspect,
  devReadyPatch,
  devReadySections,
  getEditorMode,
  readDevReady,
  readEditorMode,
  resetEditorModeForTests,
  setEditorMode,
  toggleDevMode,
  type DevNode,
} from "./editor-mode";

const off = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };

test("режим: только рисование, дизайн и разработка", () => {
  assert.equal(readEditorMode(undefined), "design");
  assert.equal(readEditorMode("нет"), "design");
  assert.equal(readEditorMode("draw"), "draw");
  assert.equal(readEditorMode("dev"), "dev");
  assert.equal(toggleDevMode("design"), "dev");
  assert.equal(toggleDevMode("draw"), "dev");
  assert.equal(toggleDevMode("dev"), "design");
  assert.equal(devHotkey({ code: "KeyD", ...off, shiftKey: true }), true);
  assert.equal(devHotkey({ code: "KeyD", ...off }), false);
  assert.equal(devHotkey({ code: "KeyD", ...off, shiftKey: true, ctrlKey: true }), false);
  assert.equal(devHotkey({ code: "KeyD", ...off, shiftKey: true, metaKey: true }), false);
  assert.equal(devHotkey({ code: "KeyD", ...off, shiftKey: true, altKey: true }), false);
  assert.equal(devHotkey({ code: "KeyF", ...off, shiftKey: true }), false);
});

test("хранилище режима не пишет документ", () => {
  resetEditorModeForTests();
  try {
    assert.equal(getEditorMode(), "design");
    setEditorMode("dev");
    assert.equal(getEditorMode(), "dev");
    setEditorMode("dev");
    assert.equal(getEditorMode(), "dev");
    setEditorMode(toggleDevMode(getEditorMode()));
    assert.equal(getEditorMode(), "design");
    setEditorMode(toggleDevMode(getEditorMode()));
    assert.equal(getEditorMode(), "dev");
    setEditorMode(toggleDevMode(getEditorMode()));
    assert.equal(getEditorMode(), "design");
  } finally {
    resetEditorModeForTests();
    assert.equal(getEditorMode(), "design");
  }
});

test("отметка секции только булево да, снятие стирает поле", () => {
  assert.equal(readDevReady(null), false);
  assert.equal(readDevReady({}), false);
  assert.equal(readDevReady({ devReady: "да" }), false);
  assert.equal(readDevReady({ devReady: 1 }), false);
  assert.equal(readDevReady({ devReady: true }), true);
  assert.deepEqual(devReadyPatch(true), { devReady: true });
  assert.deepEqual(devReadyPatch(false), { devReady: undefined });
  assert.deepEqual(Object.keys(devReadyPatch(true)), ["devReady"]);
});

test("к разработке попадают видимые секции своей страницы", () => {
  const page: DevNode = { id: "p", type: "page", parentId: null };
  const other: DevNode = { id: "o", type: "page", parentId: null };
  const ready: DevNode = { id: "s1", type: "section", parentId: "p", name: "  Макеты ", x: 10, y: 40, w: 200.4, h: 80, devReady: true };
  const lower: DevNode = { id: "s2", type: "section", parentId: "p", name: "", x: 0, y: 10, w: 50, h: 50, devReady: true };
  const plain: DevNode = { id: "s3", type: "section", parentId: "p", name: "Черновик", devReady: false };
  const hidden: DevNode = { id: "s4", type: "section", parentId: "p", name: "Скрытая", visible: false, devReady: true };
  const frame: DevNode = { id: "f", type: "frame", parentId: "s1", name: "Экран", devReady: true };
  const nested: DevNode = { id: "s5", type: "section", parentId: "f", name: "Вложенная", x: 1, y: 2, w: 3, h: 4, devReady: true };
  const foreign: DevNode = { id: "s6", type: "section", parentId: "o", name: "Чужая", devReady: true };
  const list = devReadySections([page, other, ready, lower, plain, hidden, frame, nested, foreign], "p");
  assert.deepEqual(list.map((item) => item.id), ["s5", "s2", "s1"]);
  assert.equal(list[1].name, "Секция");
  assert.equal(list[2].name, "Макеты");
  assert.equal(list[2].w, 200);
  assert.deepEqual(devReadySections([page, ready, nested], ""), []);
});

test("панель разработки читает один узел и отметку только у секции", () => {
  assert.deepEqual(devInspect(null), []);
  const frame = devInspect({ type: "frame", name: " Экран ", x: 10.2, y: -3, w: 100, h: 40, devReady: true });
  assert.deepEqual(frame.map((line) => line.id), ["name", "type", "x", "y", "w", "h"]);
  assert.equal(frame.find((line) => line.id === "name")?.value, "Экран");
  assert.equal(frame.find((line) => line.id === "type")?.value, "Фрейм");
  assert.equal(frame.find((line) => line.id === "x")?.value, "10");
  const section = devInspect({ type: "section", name: "", devReady: true, x: 0, y: 0, w: 8, h: 9 });
  assert.equal(section.find((line) => line.id === "ready")?.value, "да");
  assert.equal(section.find((line) => line.id === "name")?.value, "Без имени");
  const slice = devInspect({ type: "rect", slice: true, name: "Край", x: 1, y: 2, w: 3, h: 4 });
  assert.equal(slice.find((line) => line.id === "type")?.value, "Срез");
  assert.equal(slice.some((line) => line.id === "ready"), false);
});

test("QA: «Рисование» пока «скоро» — draw не включается и сохранённый draw открывается дизайном", async () => {
  const m = await import("./editor-mode");
  assert.equal(m.DRAW_MODE_READY, false);
  assert.equal(m.availableEditorMode("draw"), "design");
  assert.equal(m.availableEditorMode("dev"), "dev");
  m.resetEditorModeForTests();
  m.setEditorMode("draw");
  assert.equal(m.getEditorMode(), "design");
});
