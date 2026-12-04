import { test } from "node:test";
import assert from "node:assert/strict";
import { HIGHLIGHTER, MARKER_DEFAULT, isFieldTarget, markerStyle, moodboardHotkey, nextStickyPos, type HotkeyContext, type HotkeyEventLike } from "./canvas-moodboard-hotkeys";

const ctx = (c: Partial<HotkeyContext> = {}): HotkeyContext => ({ canEdit: true, editingText: false, inField: false, stickySelected: false, ...c });
const ev = (key: string, e: Partial<HotkeyEventLike> = {}): HotkeyEventLike => ({
  key, code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...e,
});

test("п.56: S ставит стикер, на русской раскладке тоже (code KeyS)", () => {
  assert.deepEqual(moodboardHotkey(ev("s"), ctx()), { kind: "sticky" });
  assert.deepEqual(moodboardHotkey({ ...ev("s"), key: "ы" }, ctx()), { kind: "sticky" });
  assert.deepEqual(moodboardHotkey(ev("S", { shiftKey: true }), ctx()), { kind: "tool", tool: "frame" });
});

test("п.56: Tab и Ctrl/Cmd+Enter — следующий стикер только при выделенном стикере", () => {
  assert.deepEqual(moodboardHotkey(ev("Tab"), ctx({ stickySelected: true })), { kind: "sticky-next" });
  assert.deepEqual(moodboardHotkey(ev("Enter", { ctrlKey: true }), ctx({ stickySelected: true })), { kind: "sticky-next" });
  assert.deepEqual(moodboardHotkey(ev("Enter", { metaKey: true }), ctx({ stickySelected: true })), { kind: "sticky-next" });
  assert.equal(moodboardHotkey(ev("Tab"), ctx()), null);
  assert.equal(moodboardHotkey(ev("Enter", { ctrlKey: true }), ctx()), null);
  assert.equal(moodboardHotkey(ev("Tab", { shiftKey: true }), ctx({ stickySelected: true })), null);
});

test("п.57: M — маркер, Shift+M — выделитель", () => {
  assert.deepEqual(moodboardHotkey(ev("m"), ctx()), { kind: "tool", tool: "freedraw", preset: "marker" });
  assert.deepEqual(moodboardHotkey({ ...ev("M", { shiftKey: true }), key: "Ь" }, ctx()), { kind: "tool", tool: "freedraw", preset: "highlighter" });
});

test("п.62: X — связь, Shift+Backspace — ластик, обычный Backspace не трогаем", () => {
  assert.deepEqual(moodboardHotkey(ev("x"), ctx()), { kind: "tool", tool: "arrow" });
  assert.deepEqual(moodboardHotkey(ev("Backspace", { shiftKey: true }), ctx()), { kind: "tool", tool: "eraser" });
  assert.equal(moodboardHotkey(ev("Backspace"), ctx()), null);
});

test("старые клавиши Excalidraw и Ctrl-сочетания не перехватываем", () => {
  for (const k of ["p", "f", "a", "e", "r", "o", "t", "v", "h", "l"]) assert.equal(moodboardHotkey(ev(k), ctx()), null, k);
  assert.equal(moodboardHotkey(ev("s", { ctrlKey: true }), ctx()), null);
  assert.equal(moodboardHotkey(ev("x", { metaKey: true }), ctx()), null);
  assert.equal(moodboardHotkey(ev("m", { altKey: true }), ctx()), null);
});

test("не перехватываем: просмотр, ввод текста, поле, повтор, IME", () => {
  assert.equal(moodboardHotkey(ev("s"), ctx({ canEdit: false })), null);
  assert.equal(moodboardHotkey(ev("s"), ctx({ editingText: true })), null);
  assert.equal(moodboardHotkey(ev("Tab"), ctx({ editingText: true, stickySelected: true })), null);
  assert.equal(moodboardHotkey(ev("s"), ctx({ inField: true })), null);
  assert.equal(moodboardHotkey(ev("s", { repeat: true }), ctx()), null);
  assert.equal(moodboardHotkey(ev("s", { isComposing: true }), ctx()), null);
});

test("п.57: стиль маркера и выделителя", () => {
  assert.deepEqual(markerStyle("highlighter", { strokeColor: "#e03131", strokeWidth: 1, opacity: 100 }), { ...HIGHLIGHTER });
  assert.deepEqual(markerStyle("marker", { ...HIGHLIGHTER }), { ...MARKER_DEFAULT });
  assert.deepEqual(markerStyle("marker", { strokeColor: "#e03131", strokeWidth: 4, opacity: 60 }), { strokeColor: "#e03131", strokeWidth: 4, opacity: 100 });
});

test("п.56: следующий стикер справа, занятые места пропускает", () => {
  const sel = { x: 0, y: 0, width: 220, height: 180 };
  assert.deepEqual(nextStickyPos(sel, [sel]), { x: 260, y: 0 });
  assert.deepEqual(nextStickyPos(sel, [sel, { x: 260, y: 0, width: 220, height: 180 }]), { x: 520, y: 0 });
});

test("цель-поле ввода", () => {
  assert.ok(isFieldTarget({ tagName: "textarea" }));
  assert.ok(isFieldTarget({ tagName: "DIV", isContentEditable: true }));
  assert.ok(!isFieldTarget({ tagName: "CANVAS" }));
  assert.ok(!isFieldTarget(null));
});
