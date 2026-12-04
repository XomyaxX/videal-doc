import assert from "node:assert/strict";
import { test } from "node:test";
import {
  actionsChord,
  actionsPaletteSnapshot,
  groupOf,
  listActions,
  registerAction,
  searchActions,
  setActionsPalette,
  toggleActionsPalette,
  type ActionCommand,
  type ChordEvent,
} from "./actions-search";

const base: ChordEvent = { code: "KeyK", key: "k", shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };

function cmd(over: Partial<ActionCommand> = {}): ActionCommand {
  return { id: "zoom", label: "Масштаб", group: "Команды", keywords: "zoom", ...over };
}

test("поиск: пустой запрос показывает все, фильтр по словам, регистр не важен", () => {
  const items = [
    cmd({ id: "b", label: "Вторая", group: "Плагины" }),
    cmd({ id: "a", label: "Альфа", group: "Команды", keywords: "scale" }),
    cmd(),
  ];
  assert.deepEqual(searchActions(items, "").map((item) => item.id), ["a", "zoom", "b"]);
  assert.deepEqual(searchActions(items, "  ПЛАГ ").map((item) => item.id), ["b"]);
  assert.deepEqual(searchActions(items, "SCALE").map((item) => item.id), ["a"]);
  assert.deepEqual(searchActions(items, "нет такого"), []);
  assert.equal(groupOf(cmd({ group: "  " })), "Команды");
  assert.equal(groupOf(cmd({ group: undefined })), "Команды");
});

test("аккорды: Ctrl+K и Ctrl+/, без Shift и Alt", () => {
  assert.equal(actionsChord({ ...base, ctrlKey: true }), "k");
  assert.equal(actionsChord({ ...base, metaKey: true }), "k");
  assert.equal(actionsChord({ ...base, ctrlKey: true, shiftKey: true }), null);
  assert.equal(actionsChord({ ...base, ctrlKey: true, altKey: true }), null);
  assert.equal(actionsChord(base), null);
  assert.equal(actionsChord({ ...base, code: "Slash", key: "/", ctrlKey: true }), "slash");
  assert.equal(actionsChord({ ...base, code: "Period", key: "/", metaKey: true }), "slash");
  assert.equal(actionsChord({ ...base, code: "Slash", key: "/", ctrlKey: true, shiftKey: true }), null);
  assert.equal(actionsChord({ ...base, code: "NumpadDivide", key: "/", ctrlKey: true }), "slash");
});

test("регистрация команды заменяет id, пустой пункт отбрасывается, окно помнит сессию", () => {
  assert.equal(actionsPaletteSnapshot().open, false);
  const first = registerAction(cmd({ id: "plug", label: "Плагин", group: "Плагины" }));
  const second = registerAction(cmd({ id: "plug", label: "Плагин 2", group: "Плагины" }));
  try {
    assert.equal(listActions().filter((item) => item.id === "plug").length, 1);
    assert.equal(listActions().find((item) => item.id === "plug")?.label, "Плагин 2");
    first();
    assert.equal(listActions().some((item) => item.id === "plug"), true);
    assert.equal(registerAction(cmd({ id: "", label: "" }))(), undefined);
    assert.equal(listActions().some((item) => item.id === ""), false);
    toggleActionsPalette();
    const session = actionsPaletteSnapshot().session;
    assert.equal(actionsPaletteSnapshot().open, true);
    setActionsPalette(true);
    assert.equal(actionsPaletteSnapshot().session, session);
    toggleActionsPalette();
    assert.equal(actionsPaletteSnapshot().open, false);
    toggleActionsPalette();
    assert.equal(actionsPaletteSnapshot().session, session + 1);
  } finally {
    first();
    second();
    setActionsPalette(false);
    assert.equal(listActions().some((item) => item.id === "plug"), false);
    assert.equal(actionsPaletteSnapshot().open, false);
  }
});
