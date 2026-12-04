import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assembleToolbar,
  coreToolbarItems,
  isHostDrawTool,
  layoutToolbarGroup,
  listToolbarExtras,
  matchToolbarHotkey,
  registerToolbarItem,
  shownMenuTool,
  subscribeToolbar,
  toolbarOwnHotkeys,
  type ToolbarItem,
} from "./toolbar-api";

const keys = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };

function pen(over: Partial<ToolbarItem> = {}): ToolbarItem {
  return {
    id: "pen",
    group: "pen",
    label: "Перо",
    hint: "P",
    hotkey: { code: "KeyP" },
    order: 10,
    editOnly: true,
    icon: "pen",
    kind: "tool",
    ...over,
  };
}

test("ядро: выделение, рука, фрейм, фигуры и текст в порядке панели", () => {
  const groups = assembleToolbar([], false);
  assert.deepEqual(groups.map((g) => g.id), ["move", "frame", "shape", "text", "actions", "comment", "resources"]);
  assert.deepEqual(groups[0].items.map((item) => item.id), ["select", "hand"]);
  const moveSlots = layoutToolbarGroup(groups[0].items);
  assert.equal(moveSlots.length, 1);
  assert.equal(moveSlots[0].kind, "menu");
  if (moveSlots[0].kind === "menu") {
    assert.equal(moveSlots[0].id, "move");
    assert.deepEqual(moveSlots[0].items.map((item) => item.id), ["select", "hand"]);
  }
  assert.deepEqual(groups[2].items.map((item) => item.id), ["rect", "line", "arrow", "ellipse", "image"]);
  const hints = Object.fromEntries(coreToolbarItems().map((item) => [item.id, item.hint]));
  assert.deepEqual(hints, {
    select: "V",
    hand: "H / пробел",
    frame: "F",
    section: "Shift+S",
    slice: "S",
    rect: "R",
    line: "L",
    arrow: "Shift+L",
    ellipse: "O",
    image: "Ctrl+Shift+K",
    text: "T",
    actions: "Ctrl+K / Ctrl+/",
    comment: "C",
    resources: "Shift+I",
  });
  assert.equal(isHostDrawTool("comment"), false);
  assert.equal(isHostDrawTool("actions"), false);
  assert.equal(isHostDrawTool("resources"), false);
  assert.equal(isHostDrawTool("rect"), true);
  assert.equal(isHostDrawTool("pen"), false);
});

test("зрителю остаются выделение, рука, действия, комментарии и ресурсы", () => {
  const groups = assembleToolbar([pen()], true);
  assert.deepEqual(groups.map((g) => g.items.map((item) => item.id)), [["select", "hand"], ["actions"], ["comment"], ["resources"]]);
});

test("регистрация: своя группа, замена id, ядро и пустой пункт не занимаются", () => {
  const drops: Array<() => void> = [];
  const off = subscribeToolbar(() => {
    /* снимок обновился */
  });
  try {
    drops.push(registerToolbarItem(pen()));
    assert.equal(listToolbarExtras().some((item) => item.id === "pen"), true);
    assert.deepEqual(
      assembleToolbar(listToolbarExtras(), false).map((g) => g.id),
      ["move", "frame", "shape", "pen", "text", "actions", "comment", "resources"],
    );

    drops.push(registerToolbarItem(pen({ id: "rect", label: "Чужой" })));
    assert.equal(coreToolbarItems().find((item) => item.id === "rect")?.label, "Прямоугольник");
    assert.equal(listToolbarExtras().some((item) => item.id === "rect"), false);

    const first = registerToolbarItem(pen({ id: "star", label: "Звезда", group: "shape", order: 40 }));
    const second = registerToolbarItem(pen({ id: "star", label: "Звезда 2", group: "shape", order: 40 }));
    const shape = assembleToolbar(listToolbarExtras(), false).find((g) => g.id === "shape");
    assert.equal(shape?.items.filter((item) => item.id === "star").length, 1);
    assert.equal(shape?.items.find((item) => item.id === "star")?.label, "Звезда 2");
    first();
    assert.equal(listToolbarExtras().some((item) => item.id === "star"), true);
    second();

    drops.push(registerToolbarItem(pen({ id: "", label: "" })));
    assert.equal(listToolbarExtras().some((item) => item.id === ""), false);
    assert.equal(listToolbarExtras().some((item) => item.id === "star"), false);

    drops.push(registerToolbarItem(pen({
      id: "text-arc",
      group: "text",
      menu: "text",
      label: "Текст по дуге",
      icon: "textArc",
      order: 20,
      hotkey: undefined,
    })));
    const text = assembleToolbar(listToolbarExtras(), false).find((group) => group.id === "text");
    const textSlots = layoutToolbarGroup(text?.items ?? []);
    assert.equal(textSlots.length, 1);
    if (textSlots[0].kind === "menu") assert.deepEqual(textSlots[0].items.map((item) => item.id), ["text", "text-arc"]);

    drops.push(registerToolbarItem(pen({
      id: "scale",
      group: "move",
      menu: "move",
      label: "Масштаб",
      hint: "K",
      icon: "scale",
      order: 30,
      hotkey: { code: "KeyK" },
    })));
    const move = assembleToolbar(listToolbarExtras(), false).find((group) => group.id === "move");
    const scaleSlots = layoutToolbarGroup(move?.items ?? []);
    assert.equal(scaleSlots.length, 1);
    if (scaleSlots[0].kind === "menu") assert.deepEqual(scaleSlots[0].items.map((item) => item.id), ["select", "hand", "scale"]);
    assert.equal(isHostDrawTool("scale"), false);
    const withScale = assembleToolbar(listToolbarExtras(), false).flatMap((group) => group.items);
    assert.equal(matchToolbarHotkey(withScale, { code: "KeyK", ...keys })?.id, "scale");
    assert.equal(matchToolbarHotkey(withScale, { code: "KeyK", ...keys, ctrlKey: true })?.id, "actions");
    assert.equal(matchToolbarHotkey(withScale, { code: "KeyV", ...keys })?.id, "select");
    const own = toolbarOwnHotkeys(withScale).map((item) => item.id);
    assert.equal(own.includes("scale"), true);
    assert.equal(own.includes("select"), false);
    assert.equal(own.includes("hand"), false);
  } finally {
    for (const drop of drops) drop();
    off();
    assert.equal(listToolbarExtras().length, 0);
  }
});

test("хоткей без модификатора не совпадает с Shift, Ctrl или Alt", () => {
  const items = [...coreToolbarItems(), pen()];
  assert.equal(matchToolbarHotkey(items, { code: "KeyR", ...keys })?.id, "rect");
  assert.equal(matchToolbarHotkey(items, { code: "KeyR", ...keys, shiftKey: true }), null);
  assert.equal(matchToolbarHotkey(items, { code: "KeyP", ...keys })?.id, "pen");
  assert.equal(matchToolbarHotkey(items, { code: "KeyP", ...keys, ctrlKey: true }), null);
  assert.equal(matchToolbarHotkey(items, { code: "KeyP", ...keys, metaKey: true }), null);
  assert.equal(matchToolbarHotkey(items, { code: "KeyP", ...keys, altKey: true }), null);
  const withMod = pen({ id: "actions", kind: "action", hotkey: { code: "KeyK", mod: true }, group: "actions" });
  assert.equal(matchToolbarHotkey([withMod], { code: "KeyK", ...keys, ctrlKey: true })?.id, "actions");
  assert.equal(matchToolbarHotkey([withMod], { code: "KeyK", ...keys }), null);
  assert.equal(matchToolbarHotkey(items, { code: "KeyS", ...keys })?.id, "slice");
  assert.equal(matchToolbarHotkey(items, { code: "KeyS", ...keys, shiftKey: true })?.id, "section");
  assert.equal(matchToolbarHotkey(items, { code: "KeyS", ...keys, ctrlKey: true }), null);
  assert.equal(matchToolbarHotkey(items, { code: "KeyL", ...keys })?.id, "line");
  assert.equal(matchToolbarHotkey(items, { code: "KeyL", ...keys, shiftKey: true })?.id, "arrow");
  assert.equal(matchToolbarHotkey(items, { code: "KeyK", ...keys, ctrlKey: true, shiftKey: true })?.id, "image");
  assert.equal(matchToolbarHotkey(items, { code: "KeyK", ...keys, ctrlKey: true })?.id, "actions");
  assert.equal(matchToolbarHotkey(items, { code: "KeyK", ...keys, metaKey: true })?.id, "actions");
  assert.equal(matchToolbarHotkey(items, { code: "KeyC", ...keys })?.id, "comment");
  assert.equal(matchToolbarHotkey(items, { code: "KeyC", ...keys, ctrlKey: true }), null);
  assert.equal(matchToolbarHotkey(items, { code: "KeyC", ...keys, shiftKey: true }), null);
  assert.equal(matchToolbarHotkey(items, { code: "KeyI", ...keys, shiftKey: true })?.id, "resources");
  assert.equal(matchToolbarHotkey(items, { code: "KeyI", ...keys }), null);
  assert.equal(matchToolbarHotkey(items, { code: "KeyI", ...keys, shiftKey: true, ctrlKey: true }), null);
});

test("фрейм, секция и срез — одна выпадашка, F остаётся редактору", () => {
  const frame = assembleToolbar([], false).find((group) => group.id === "frame");
  assert.deepEqual(frame?.items.map((item) => item.id), ["frame", "section", "slice"]);
  const slots = layoutToolbarGroup(frame?.items ?? []);
  assert.equal(slots.length, 1);
  assert.equal(slots[0].kind, "menu");
  if (slots[0].kind === "menu") assert.deepEqual(slots[0].items.map((item) => item.id), ["frame", "section", "slice"]);
  const own = toolbarOwnHotkeys(assembleToolbar([], false).flatMap((group) => group.items)).map((item) => item.id);
  assert.deepEqual(own, ["section", "slice", "arrow", "image", "actions", "comment", "resources"]);
  assert.equal(shownMenuTool("select", "section", ["frame", "section", "slice"]), "section");
  assert.equal(shownMenuTool("slice", "frame", ["frame", "section", "slice"]), "slice");
  assert.equal(shownMenuTool("select", "нет", ["frame", "section", "slice"]), "frame");
  assert.equal(isHostDrawTool("section"), true);
  assert.equal(isHostDrawTool("slice"), true);
  assert.equal(isHostDrawTool("arrow"), true);
  assert.equal(isHostDrawTool("image"), false);
  const shape = assembleToolbar([], false).find((group) => group.id === "shape");
  const shapeSlots = layoutToolbarGroup(shape?.items ?? []);
  assert.equal(shapeSlots.length, 1);
  assert.equal(shapeSlots[0].kind, "menu");
});

test("текст — одна выпадашка, голая T остаётся редактору", () => {
  const text = assembleToolbar([], false).find((group) => group.id === "text");
  assert.equal(text?.items[0]?.menu, "text");
  const alone = layoutToolbarGroup(text?.items ?? []);
  assert.equal(alone.length, 1);
  assert.equal(alone[0].kind, "menu");
  if (alone[0].kind === "menu") {
    assert.equal(alone[0].id, "text");
    assert.deepEqual(alone[0].items.map((item) => item.id), ["text"]);
  }
  const own = toolbarOwnHotkeys(text?.items ?? []).map((item) => item.id);
  assert.deepEqual(own, []);
  assert.equal(isHostDrawTool("text"), true);
  assert.equal(isHostDrawTool("text-arc"), false);
});
