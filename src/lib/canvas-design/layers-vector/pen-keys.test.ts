import { test } from "node:test";
import assert from "node:assert/strict";
import { penDraftKey, redoAnchor, undoAnchor, isPenCommandKey, penKeyFocusRoute, shouldBlurOnCanvasDown } from "./pen-keys";
import { addAnchor, emptyDraft } from "./pen";

const k = (code: string, mods: Partial<{ ctrl: boolean; meta: boolean; shift: boolean; alt: boolean }> = {}) => ({ code, ctrl: false, meta: false, shift: false, alt: false, ...mods });
const st = (anchors: number, redo = 0, mode: string | null = "pen") => ({ mode, anchors, redo });

test("перо п.4: Ctrl+Z / Cmd+Z при незавершённом пути снимает последнюю точку", () => {
  assert.equal(penDraftKey({ ...st(3), key: k("KeyZ", { ctrl: true }) }), "undo-anchor");
  assert.equal(penDraftKey({ ...st(1), key: k("KeyZ", { meta: true }) }), "undo-anchor");
});

test("перо: только что взведённое перо без точек и без снятых — Ctrl+Z уходит в общую историю", () => {
  assert.equal(penDraftKey({ ...st(0), key: k("KeyZ", { ctrl: true }) }), null);
  assert.equal(penDraftKey({ ...st(0, 0, null), key: k("KeyZ", { ctrl: true }) }), null);
  assert.equal(penDraftKey({ ...st(4, 0, "edit"), key: k("KeyZ", { ctrl: true }) }), null);
});

test("P2-02: точки кончились (есть снятые) — Ctrl+Z ничего не делает и историю не откатывает", () => {
  assert.equal(penDraftKey({ ...st(0, 2), key: k("KeyZ", { ctrl: true }) }), "swallow");
});

test("P2-03: Ctrl+Shift+Z и Ctrl+Y возвращают снятые точки; без снятых — гасятся при черновике", () => {
  assert.equal(penDraftKey({ ...st(1, 2), key: k("KeyZ", { ctrl: true, shift: true }) }), "redo-anchor");
  assert.equal(penDraftKey({ ...st(0, 1), key: k("KeyY", { ctrl: true }) }), "redo-anchor");
  assert.equal(penDraftKey({ ...st(2, 0), key: k("KeyZ", { ctrl: true, shift: true }) }), "swallow");
  assert.equal(penDraftKey({ ...st(0, 0), key: k("KeyY", { ctrl: true }) }), null);
  assert.equal(penDraftKey({ ...st(2), key: k("KeyZ") }), null);
  assert.equal(penDraftKey({ ...st(2), key: k("KeyZ", { ctrl: true, alt: true }) }), null);
});

test("P2-02/03: снять три точки, вернуть две — порядок и координаты сохраняются", () => {
  let d = emptyDraft();
  for (const p of [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 5 }]) d = addAnchor(d, p);
  let s = { draft: d, redo: [] as typeof d.anchors };
  s = undoAnchor(s); s = undoAnchor(s); s = undoAnchor(s);
  assert.equal(s.draft.anchors.length, 0);
  assert.equal(s.redo.length, 3);
  const same = undoAnchor(s);
  assert.equal(same.draft.anchors.length, 0);
  assert.equal(same.redo.length, 3);
  s = redoAnchor(redoAnchor(s));
  assert.deepEqual(s.draft.anchors.map((a) => [a.x, a.y]), [[0, 0], [10, 0]]);
  assert.equal(s.redo.length, 1);
});

// B1: фокус в поле/ползунке толщины не должен «съедать» клавиши пера

test("B1: клавиши пера — Ctrl/⌘+Z, Ctrl+Shift+Z, Ctrl+Y, Enter, Esc; цифры и стрелки — нет", () => {
  for (const key of [k("KeyZ", { ctrl: true }), k("KeyZ", { meta: true }), k("KeyZ", { ctrl: true, shift: true }), k("KeyY", { ctrl: true }), k("Enter"), k("NumpadEnter"), k("Escape")]) assert.equal(isPenCommandKey(key), true, key.code);
  for (const key of [k("Digit5"), k("ArrowLeft"), k("Backspace"), k("KeyZ"), k("KeyZ", { ctrl: true, alt: true }), k("Tab")]) assert.equal(isPenCommandKey(key), false, key.code);
});

test("B1: фокус в контроле стиля пера + клавиша пера → снять фокус и обработать; прочие клавиши — контролу", () => {
  const ctl = { tag: "INPUT", penControl: true };
  assert.equal(penKeyFocusRoute(ctl, k("Enter")), "blur-and-handle");
  assert.equal(penKeyFocusRoute(ctl, k("Escape")), "blur-and-handle");
  assert.equal(penKeyFocusRoute(ctl, k("KeyZ", { ctrl: true })), "blur-and-handle");
  assert.equal(penKeyFocusRoute(ctl, k("Digit7")), "ignore");
  assert.equal(penKeyFocusRoute(ctl, k("ArrowRight")), "ignore");
});

test("B1: обычное поле ввода (переименование, текст, инспектор) клавиши пера не отдаёт", () => {
  for (const t of [{ tag: "INPUT" }, { tag: "TEXTAREA" }, { tag: "SELECT" }, { tag: "DIV", editable: true }]) {
    assert.equal(penKeyFocusRoute(t, k("Enter")), "ignore");
    assert.equal(penKeyFocusRoute(t, k("KeyZ", { ctrl: true })), "ignore");
  }
  assert.equal(penKeyFocusRoute(null, k("Enter")), "handle");
  assert.equal(penKeyFocusRoute({ tag: "BUTTON" }, k("Enter")), "handle");
  assert.equal(penKeyFocusRoute({ tag: "CANVAS" }, k("KeyZ", { ctrl: true })), "handle");
});

test("B1: клик по холсту снимает фокус с любого поля ввода, но не с кнопки/холста", () => {
  assert.equal(shouldBlurOnCanvasDown({ tag: "INPUT", penControl: true }), true);
  assert.equal(shouldBlurOnCanvasDown({ tag: "INPUT" }), true);
  assert.equal(shouldBlurOnCanvasDown({ tag: "TEXTAREA" }), true);
  assert.equal(shouldBlurOnCanvasDown({ tag: "DIV", editable: true }), true);
  assert.equal(shouldBlurOnCanvasDown({ tag: "BUTTON" }), false);
  assert.equal(shouldBlurOnCanvasDown({ tag: "BODY" }), false);
  assert.equal(shouldBlurOnCanvasDown(null), false);
});
