import { test } from "node:test";
import assert from "node:assert/strict";
import { CanvasDocError, mergeElements, referencedFileIds, sanitizeDoc, type SceneElement } from "./canvas-doc";

const el = (id: string, version: number, versionNonce = 1, extra: Partial<SceneElement> = {}): SceneElement => ({
  id,
  type: "rectangle",
  version,
  versionNonce,
  ...extra,
});

test("sanitizeDoc убирает dataURL и лишний appState", () => {
  const doc = sanitizeDoc({
    elements: [el("a", 1, 1, { big: "data:image/png;base64," + "A".repeat(5000) })],
    appState: { viewBackgroundColor: "#fff", zoom: { value: 3 }, scrollX: 10 },
  });
  assert.equal(doc.elements.length, 1);
  assert.equal("big" in doc.elements[0], false);
  assert.deepEqual(doc.appState, { viewBackgroundColor: "#fff" });
});

test("sanitizeDoc отклоняет мусор", () => {
  assert.throws(() => sanitizeDoc({ elements: "x" }), CanvasDocError);
  assert.throws(() => sanitizeDoc({ elements: [{ id: "../x", type: "rect", version: 1 }] }), CanvasDocError);
});

test("mergeElements: бо́льшая версия побеждает, удаление не воскресает", () => {
  const server = [el("a", 3), el("b", 1), el("c", 2, 1, { isDeleted: true })];
  const local = [el("a", 2), el("b", 2), el("c", 1), el("d", 1)];
  const merged = mergeElements(local, server);
  const map = new Map(merged.map((e) => [e.id, e]));
  assert.equal(map.get("a")!.version, 3);
  assert.equal(map.get("b")!.version, 2);
  assert.equal(map.get("c")!.isDeleted, true);
  assert.ok(map.has("d"));
});

test("mergeElements: равные версии — меньший versionNonce", () => {
  const merged = mergeElements([el("a", 2, 50, { x: 1 })], [el("a", 2, 10, { x: 2 })]);
  assert.equal(merged[0].x, 2);
});

test("referencedFileIds только живые картинки", () => {
  const doc = sanitizeDoc({
    elements: [
      { id: "i1", type: "image", version: 1, versionNonce: 1, fileId: "f1" },
      { id: "i2", type: "image", version: 1, versionNonce: 1, fileId: "f2", isDeleted: true },
    ],
  });
  assert.deepEqual(referencedFileIds(doc), ["f1"]);
});

test("BUG-01: пустая сцена поверх непустой требует явного clear", async () => {
  const { needsExplicitClear, emptyDoc } = await import("./canvas-doc");
  const el = (id: string, isDeleted = false) => ({ id, type: "rectangle", version: 2, versionNonce: 1, isDeleted });
  const full = { ...emptyDoc(), elements: [el("a"), el("b")] };
  assert.equal(needsExplicitClear(full, emptyDoc()), true); // [] от разобранного редактора
  assert.equal(needsExplicitClear(full, { ...emptyDoc(), elements: [el("a", true), el("b", true)] }), true); // «удалить всё» — тоже только с clear
  assert.equal(needsExplicitClear(full, { ...emptyDoc(), elements: [el("a"), el("b", true)] }), false);
  assert.equal(needsExplicitClear(emptyDoc(), emptyDoc()), false); // пустой холст остаётся пустым
  assert.equal(needsExplicitClear({ ...emptyDoc(), elements: [el("a", true)] }, emptyDoc()), false);
});
