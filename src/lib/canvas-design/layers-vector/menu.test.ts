import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { buildIndex, defaultNode, docToSnapshot, initDesignDoc, insertNodes } from "@/lib/canvas-ydoc";
import {
  buildMenu,
  extensionFlags,
  hotkeyAction,
  initialFocus,
  invokeExtension,
  layersAtPoint,
  menuKey,
  registerMenuAction,
  selectionMenuContext,
  type MenuAction,
  type MenuContext,
  type MenuItem,
} from "./menu";

function editor(over: Partial<MenuContext> = {}): MenuContext {
  const base = selectionMenuContext(
    [
      { type: "rect", parentId: "p", visible: true, locked: false },
      { type: "ellipse", parentId: "p", visible: true, locked: false },
    ],
    { canEdit: true, hasPaste: false },
  );
  return { ...base, ...over, features: over.features ?? base.features, extensions: over.extensions ?? base.extensions };
}

function labels(items: MenuItem[]): string[] {
  const out: string[] = [];
  for (const it of items) {
    out.push(it.label);
    for (const c of it.children ?? []) out.push(c.label);
  }
  return out;
}

function byId(items: MenuItem[], id: string): MenuItem {
  const hit = items.find((it) => it.id === id) ?? items.flatMap((it) => it.children ?? []).find((it) => it.id === id);
  if (!hit) throw new Error(id);
  return hit;
}

const FIGMA = [
  "Копировать",
  "Вставить сюда",
  "Вставить с заменой",
  "Копировать/вставить как",
  "Копировать как PNG",
  "Копировать как SVG",
  "Копировать как CSS",
  "Копировать свойства",
  "Вставить свойства",
  "Выбрать слой",
  "На передний план",
  "На задний план",
  "Переместить вперёд",
  "Переместить назад",
  "Сгруппировать",
  "Разгруппировать",
  "Обернуть во фрейм",
  "Сплющить",
  "Обводку в контур",
  "Использовать как маску",
  "Булевы операции",
  "Добавить автолейаут",
  "Создать компонент",
  "Плагины",
  "Показать/скрыть",
  "Закрепить/открепить",
  "Отразить по горизонтали",
  "Отразить по вертикали",
  "Дублировать",
  "Удалить",
  "Переименовать",
];

test("редактор: состав Figma без обрезки, виджетов и сборки кодом", () => {
  const text = labels(buildMenu(editor())).join("|");
  for (const s of FIGMA) assert.ok(text.includes(s), s);
  assert.equal(/обрезк/i.test(text), false);
  assert.equal(/заменить картин/i.test(text), false);
  assert.equal(/виджет/i.test(text), false);
  assert.equal(/движен/i.test(text), false);
  assert.equal(/кодом/i.test(text), false);
});

test("горячие клавиши стоят справа у пунктов", () => {
  const items = buildMenu(editor({ hasPaste: true, hasProps: true, hasStroke: true, features: { flip: true, mask: true, boolean: true }, allBoolean: true }));
  const want: Record<string, string> = {
    copy: "Ctrl+C",
    pasteReplace: "Ctrl+Shift+R",
    copyProps: "Ctrl+Alt+C",
    pasteProps: "Ctrl+Alt+V",
    front: "]",
    back: "[",
    forward: "Ctrl+]",
    backward: "Ctrl+[",
    group: "Ctrl+G",
    ungroup: "Ctrl+Shift+G",
    frame: "Ctrl+Alt+G",
    flatten: "Alt+Shift+F",
    outline: "Ctrl+Alt+O",
    mask: "Ctrl+Alt+M",
    autoLayout: "Shift+A",
    component: "Ctrl+Alt+K",
    hide: "Ctrl+Shift+H",
    lock: "Ctrl+Shift+L",
    flipH: "Shift+H",
    flipV: "Shift+V",
  };
  for (const [id, shortcut] of Object.entries(want)) assert.equal(byId(items, id).shortcut, shortcut, id);
});

test("зритель на объекте видит только копирование, на пустом месте — вид без вставки", () => {
  const items = buildMenu(selectionMenuContext([{ type: "rect", parentId: "p" }], { canEdit: false, hasPaste: true }));
  assert.deepEqual(items.map((it) => it.action), ["copy"]);
  const empty = buildMenu({ ...editor({ canEdit: false, count: 0, place: "canvas" }) });
  assert.deepEqual(empty.map((it) => it.id), ["toggleUi", "zoomFit", "selectAll"]);
  assert.equal(buildMenu(selectionMenuContext([], { canEdit: false, hasPaste: true })).length, 0);
});

test("пустое место холста: вставить сюда, интерфейс, масштаб, выделить всё", () => {
  const items = buildMenu(editor({ place: "canvas", count: 0, hasPaste: true }));
  assert.deepEqual(items.map((it) => it.label), ["Вставить сюда", "Показать/скрыть интерфейс", "Подогнать по размеру", "Выделить всё"]);
  assert.equal(byId(items, "pasteHere").enabled, true);
  assert.equal(byId(items, "toggleUi").shortcut, "Ctrl+\\");
  assert.equal(byId(items, "zoomFit").shortcut, "Shift+1");
  assert.equal(byId(items, "selectAll").shortcut, "Ctrl+A");
  assert.equal(byId(buildMenu(editor({ place: "canvas", hasPaste: false })), "pasteHere").enabled, false);
});

test("группа и фрейм — один родитель; подписи показа и замка постоянные", () => {
  const same = editor();
  assert.equal(byId(buildMenu(same), "group").enabled, true);
  assert.equal(byId(buildMenu(same), "frame").enabled, true);
  assert.equal(byId(buildMenu(editor({ count: 1, sameParent: true })), "group").enabled, false);
  assert.equal(byId(buildMenu(editor({ count: 1, sameParent: true })), "frame").enabled, true);
  assert.equal(byId(buildMenu(editor({ sameParent: false })), "group").enabled, false);
  assert.equal(byId(buildMenu(editor({ sameParent: false })), "frame").enabled, false);
  assert.equal(byId(buildMenu(editor({ allHidden: true })), "hide").label, "Показать/скрыть");
  assert.equal(byId(buildMenu(editor({ allLocked: true })), "lock").label, "Закрепить/открепить");
  assert.equal(byId(buildMenu(editor({ hasGroup: true })), "ungroup").enabled, true);
  assert.equal(byId(buildMenu(editor()), "pasteHere").enabled, false);
  assert.equal(byId(buildMenu(editor({ hasPaste: true })), "pasteReplace").enabled, true);
  assert.equal(byId(buildMenu(editor()), "outline").enabled, false);
  assert.equal(byId(buildMenu(editor({ hasStroke: true })), "outline").enabled, true);
});

test("автолейаут, компонент и плагины серые, пока их не зарегистрировали", () => {
  const off = buildMenu(editor());
  assert.equal(byId(off, "autoLayout").enabled, false);
  assert.equal(byId(off, "component").enabled, false);
  assert.equal(byId(off, "plugins").enabled, false);
  assert.equal(byId(off, "plugin-none").label, "Нет плагинов");
  const on = buildMenu(editor({ extensions: { autoLayout: true, component: true, plugins: [{ id: "plugin:tidy", label: "Разложить" }] } }));
  assert.equal(byId(on, "autoLayout").enabled, true);
  assert.equal(byId(on, "component").enabled, true);
  assert.equal(byId(on, "plugin:tidy").label, "Разложить");
  assert.equal(byId(on, "plugin:tidy").enabled, true);
});

test("отражение, маска и булевы выключены, пока нет своих команд", () => {
  const items = buildMenu(editor());
  assert.equal(byId(items, "flipH").enabled, false);
  assert.equal(byId(items, "flipV").enabled, false);
  assert.equal(byId(items, "mask").enabled, false);
  assert.equal(byId(items, "boolean").enabled, false);
  const on = buildMenu(editor({ features: { flip: true, mask: true, boolean: true } }));
  assert.equal(byId(on, "flipH").enabled, true);
  assert.equal(byId(on, "mask").enabled, true);
  assert.equal(byId(on, "bool-subtract").enabled, true);
  assert.equal(byId(on, "flatten").enabled, false);
  const flat = selectionMenuContext([{ type: "boolean", parentId: "p" }], {
    canEdit: true,
    hasPaste: false,
    features: { flip: true, mask: true, boolean: true },
  });
  assert.equal(byId(buildMenu(flat), "flatten").enabled, true);
  assert.equal(byId(buildMenu(editor({ count: 1, features: { flip: true, mask: true, boolean: true } })), "mask").enabled, false);
  const unmask = selectionMenuContext([{ type: "mask", parentId: "p" }], {
    canEdit: true,
    hasPaste: false,
    features: { flip: true, mask: true, boolean: false },
  });
  assert.equal(byId(buildMenu(unmask), "mask").label, "Снять маску");
  assert.equal(byId(buildMenu(unmask), "mask").enabled, true);
});

test("стрелки пропускают недоступное, Enter на подменю открывает его, Esc закрывает", () => {
  const items = buildMenu(editor());
  const focus = initialFocus(items);
  assert.equal(items[focus.row].id, "copy");
  const down = menuKey(items, focus, "ArrowDown");
  assert.equal(down.kind, "focus");
  if (down.kind !== "focus") return;
  assert.equal(items[down.focus.row].id, "copyAs");
  const opened = menuKey(items, down.focus, "Enter");
  assert.equal(opened.kind, "focus");
  if (opened.kind === "focus") assert.equal(items[opened.focus.row].children?.[opened.focus.sub ?? 0].id, "copyPng");
  assert.deepEqual(menuKey(items, focus, "Escape"), { kind: "close" });
});

test("подменю булевых: вправо, Enter, Esc возвращает на пункт", () => {
  const items = buildMenu(editor({ features: { flip: false, mask: false, boolean: true } }));
  const row = items.findIndex((it) => it.id === "boolean");
  const opened = menuKey(items, { row, sub: null }, "ArrowRight");
  assert.equal(opened.kind, "focus");
  if (opened.kind !== "focus") return;
  assert.equal(opened.focus.sub, 0);
  assert.deepEqual(menuKey(items, opened.focus, "Enter"), { kind: "run", action: "bool-union" });
  const back = menuKey(items, opened.focus, "Escape");
  assert.deepEqual(back, { kind: "focus", focus: { row, sub: null } });
});

test("выбрать слой отдаёт id объекта под курсором", () => {
  const items = buildMenu(editor({ stack: [{ id: "top", name: "Верх" }, { id: "low", name: "Низ" }] }));
  const row = items.findIndex((it) => it.id === "selectLayer");
  const opened = menuKey(items, { row, sub: null }, "ArrowRight");
  assert.equal(opened.kind, "focus");
  if (opened.kind !== "focus") return;
  assert.deepEqual(menuKey(items, opened.focus, "Enter"), { kind: "run", action: "selectLayer" satisfies MenuAction, targetId: "top" });
});

test("контекст отбрасывает страницу и чужого родителя", () => {
  const mixed = selectionMenuContext(
    [
      { type: "page", parentId: null },
      { type: "rect", parentId: "p" },
      { type: "rect", parentId: "f" },
    ],
    { canEdit: true, hasPaste: false },
  );
  assert.equal(mixed.count, 2);
  assert.equal(mixed.sameParent, false);
});

test("слои под точкой идут сверху вниз", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const back = defaultNode("rect", { id: "back", parentId: pageId, index: "a0", name: "Низ", x: 0, y: 0, w: 100, h: 80 });
  const front = defaultNode("rect", { id: "front", parentId: pageId, index: "a1", name: "Верх", x: 10, y: 10, w: 40, h: 40 });
  insertNodes(doc, [back, front]);
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const hit = layersAtPoint(ix, pageId, { x: 20, y: 20 });
  assert.deepEqual(hit.map((s) => s.id), ["front", "back"]);
  assert.deepEqual(layersAtPoint(ix, pageId, { x: 90, y: 70 }).map((s) => s.id), ["back"]);
  assert.equal(layersAtPoint(ix, pageId, { x: 200, y: 200 }).length, 0);
});

test("горячие клавиши совпадают с подписями меню", () => {
  const key = (code: string, mod = false, alt = false, shift = false) => hotkeyAction({ ctrlKey: mod, metaKey: false, altKey: alt, shiftKey: shift, code });
  assert.equal(key("KeyR", true, false, true), "pasteReplace");
  assert.equal(key("KeyC", true, true, false), "copyProps");
  assert.equal(key("KeyV", true, true, false), "pasteProps");
  assert.equal(key("KeyG", true, true, false), "frame");
  assert.equal(key("KeyF", false, true, true), "flatten");
  assert.equal(key("KeyE", true, false, false), "flatten");
  assert.equal(key("KeyO", true, true, false), "outline");
  assert.equal(key("KeyM", true, true, false), "mask");
  assert.equal(key("KeyH", true, false, true), "hide");
  assert.equal(key("KeyL", true, false, true), "lock");
  assert.equal(key("KeyH", false, false, true), "flipH");
  assert.equal(key("KeyV", false, false, true), "flipV");
  assert.equal(key("KeyA", false, false, true), "autoLayout");
  assert.equal(key("KeyK", true, true, false), "component");
  assert.equal(key("Backslash", true, false, false), "toggleUi");
  assert.equal(key("KeyG", true, false, false), null);
});

test("registerMenuAction включает пункт и снимается", () => {
  assert.equal(extensionFlags().autoLayout, false);
  let got: string[] = [];
  const off = registerMenuAction("auto-layout", (ctx) => {
    got = ctx.ids;
  });
  const plug = registerMenuAction("plugin:tidy", () => {}, "Разложить");
  try {
    assert.equal(extensionFlags().autoLayout, true);
    assert.deepEqual(extensionFlags().plugins, [{ id: "plugin:tidy", label: "Разложить" }]);
    invokeExtension("auto-layout", ["a"]);
    assert.deepEqual(got, ["a"]);
  } finally {
    off();
    plug();
  }
  assert.equal(extensionFlags().autoLayout, false);
  assert.equal(extensionFlags().plugins.length, 0);
});

test("QA P2-9: у компонента и экземпляра в меню те же действия, что в инспекторе", async () => {
  const { registerComponentOps } = await import("./menu");
  const calls: string[] = [];
  const offA = registerMenuAction("component", () => calls.push("create"));
  const offB = registerComponentOps(({ ids, op }) => calls.push(`${op}:${ids[0]}`));
  try {
    const ext = extensionFlags();
    assert.equal(ext.componentOps, true);
    const comp = buildMenu(editor({ count: 1, componentKind: "component", extensions: ext }));
    assert.equal(byId(comp, "component-instance").enabled, true);
    assert.ok(labels(comp).includes("Создать экземпляр"));
    const inst = buildMenu(editor({ count: 1, componentKind: "instance", extensions: ext }));
    assert.equal(byId(inst, "component").enabled, false, "из экземпляра компонент не создаём");
    assert.ok(["К мастеру", "Отвязать экземпляр", "Сбросить переопределения"].every((l) => labels(inst).includes(l)));
    const rect = buildMenu(editor({ count: 1, componentKind: null, extensions: ext }));
    assert.equal(byId(rect, "component").enabled, true, "«Создать компонент» у прямоугольника не серый");
    assert.ok(!labels(rect).includes("К мастеру"));
    invokeExtension(byId(inst, "component-detach").targetId!, ["i1"]);
    invokeExtension("component", ["r1"]);
    assert.deepEqual(calls, ["detach:i1", "create"]);
  } finally {
    offA();
    offB();
  }
  assert.equal(extensionFlags().componentOps, false);
});
