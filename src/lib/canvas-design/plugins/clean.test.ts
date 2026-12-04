import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { LOCAL_ORIGIN, buildIndex, defaultNode, docToSnapshot, indicesBetween, initDesignDoc, insertNodes, lastChildIndex, newUndoManager, type NodeData } from "../../canvas-ydoc";
import { commitLocal, freshIndex } from "./api";
import { applyClean, planClean } from "./clean";

function tree(): NodeData[] {
  const page = defaultNode("page", { id: "page", index: "a0", name: "Лист" });
  const hidden = defaultNode("frame", { id: "hid", parentId: "page", index: "a0", name: "Черновик", visible: false, x: 1, y: 2, w: 30, h: 40 });
  const inside = defaultNode("rect", { id: "inside", parentId: "hid", index: "a0", name: "Внутри", x: 0, y: 0, w: 10, h: 10 });
  const locked = defaultNode("image", { id: "lock", parentId: "page", index: "a1", name: "Секрет", visible: false, locked: true, x: 4.2, y: 4.2, w: 10, h: 10 });
  const outer = defaultNode("group", { id: "outer", parentId: "page", index: "a2", name: "Внешняя", x: 10, y: 20, w: 80, h: 80 });
  const inner = defaultNode("group", { id: "inner", parentId: "outer", index: "a0", name: "Внутренняя", x: 5, y: 6, w: 40, h: 40 });
  const shape = defaultNode("rect", { id: "shape", parentId: "inner", index: "a0", name: "Rectangle 7", x: 1.4, y: 2.6, w: 10.2, h: 8, rotation: 0 });
  const arc = defaultNode("group", { id: "arc", parentId: "page", index: "a3", name: "Дуга", x: 0, y: 0, w: 20, h: 20, pluginKind: "arc-text" });
  const letter = defaultNode("text", { id: "letter", parentId: "arc", index: "a0", name: "А", x: 0, y: 0, w: 8, h: 12 });
  const ready = defaultNode("rect", { id: "ready", parentId: "page", index: "a4", name: "Прямоугольник", x: 3, y: 4, w: 5, h: 6 });
  return [page, hidden, inside, locked, outer, inner, shape, arc, letter, ready];
}

test("план: скрытое, одиночные группы, пиксели, имя; замок и дуга остаются", () => {
  const ix = buildIndex(Object.fromEntries(tree().map((n) => [n.id, n])));
  const plan = planClean(ix);
  assert.equal(plan.skippedLocked, 1);
  assert.deepEqual(
    plan.changes.filter((c) => c.op === "delete").map((c) => c.id),
    ["hid"],
  );
  assert.deepEqual(
    plan.changes.filter((c) => c.op === "ungroup").map((c) => c.id),
    ["inner", "outer"],
  );
  const round = plan.changes.find((c) => c.op === "round" && c.id === "shape");
  assert.ok(round && round.op === "round");
  assert.deepEqual(round.to, { x: 16, y: 29, w: 10, h: 8 });
  const rename = plan.changes.find((c) => c.op === "rename" && c.id === "shape");
  assert.ok(rename && rename.op === "rename");
  assert.equal(rename.next, "Прямоугольник");
  assert.equal(plan.changes.some((c) => c.id === "lock" || c.id === "arc" || c.id === "ready" || c.id === "inside"), false);
  assert.equal(planClean(ix).changes.length, plan.changes.length);
});

test("применение одним undo, повторный план пуст по структуре", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const nodes = tree().filter((n) => n.id !== "page");
  for (const n of nodes) if (n.parentId === "page") n.parentId = pageId;
  commitLocal(doc, () => {
    const idx = indicesBetween(lastChildIndex(freshIndex(doc), pageId), null, nodes.filter((n) => n.parentId === pageId).length);
    let k = 0;
    for (const n of nodes) if (n.parentId === pageId) n.index = idx[k++];
    insertNodes(doc, nodes, LOCAL_ORIGIN);
  });
  um.stopCapturing();
  const before = um.undoStack.length;
  const plan = planClean(freshIndex(doc));
  assert.equal(applyClean(doc, { changes: [], skippedLocked: 0 }, () => um.stopCapturing()), false);
  assert.equal(um.undoStack.length, before);
  assert.equal(applyClean(doc, plan, () => um.stopCapturing()), true);
  assert.equal(um.undoStack.length, before + 1);

  const snap = () => docToSnapshot(doc).nodes;
  assert.equal(snap()[nodes.find((n) => n.id === "hid")!.id], undefined);
  assert.equal(snap().inside, undefined);
  const shape = Object.values(snap()).find((n) => n.w === 10 && n.h === 8 && n.type === "rect");
  assert.ok(shape);
  assert.equal(shape!.parentId, pageId);
  assert.equal(shape!.name, "Прямоугольник");
  assert.equal(shape!.x, 16);
  assert.equal(shape!.y, 29);
  assert.equal(Object.values(snap()).some((n) => n.pluginKind === "arc-text"), true);
  assert.equal(Object.values(snap()).some((n) => n.locked && n.visible === false), true);
  const again = planClean(freshIndex(doc));
  assert.equal(again.changes.some((c) => c.op === "delete" || c.op === "ungroup" || c.op === "round"), false);

  um.undo();
  const back = docToSnapshot(doc).nodes;
  assert.equal(Object.values(back).some((n) => n.name === "Черновик" && n.visible === false), true);
  assert.equal(Object.values(back).some((n) => n.name === "Rectangle 7"), true);
  assert.equal(Object.values(back).find((n) => n.name === "Rectangle 7")!.x, 1.4);
  um.redo();
  assert.equal(Object.values(docToSnapshot(doc).nodes).some((n) => n.name === "Rectangle 7"), false);
});

test("QA P2-11: свои имена не трогаем, авто-имена — по-русски, без внутренних типов", () => {
  const page = defaultNode("page", { id: "page", index: "a0", name: "Лист" });
  const kids = [
    defaultNode("image", { id: "icon", parentId: "page", index: "a0", name: "icon-512", x: 0, y: 0, w: 10, h: 10 }),
    defaultNode("rect", { id: "btn", parentId: "page", index: "a1", name: "Кнопка", x: 0, y: 0, w: 10, h: 10 }),
    defaultNode("vector", { id: "vec", parentId: "page", index: "a2", name: "vector", x: 0, y: 0, w: 10, h: 10 }),
    defaultNode("star", { id: "star", parentId: "page", index: "a3", name: "Star 2", x: 0, y: 0, w: 10, h: 10 }),
    defaultNode("polygon", { id: "poly", parentId: "page", index: "a4", name: "", x: 0, y: 0, w: 10, h: 10 }),
    defaultNode("ellipse", { id: "ell", parentId: "page", index: "a5", name: "Прямоугольник 3", x: 0, y: 0, w: 10, h: 10 }),
    defaultNode("boolean", { id: "bool", parentId: "page", index: "a6", name: "boolean", x: 0, y: 0, w: 10, h: 10 }),
  ];
  const ix = buildIndex(Object.fromEntries([page, ...kids].map((n) => [n.id, n])));
  const renames = Object.fromEntries(
    planClean(ix)
      .changes.filter((c) => c.op === "rename")
      .map((c) => [c.id, c.op === "rename" ? c.next : ""]),
  );
  assert.deepEqual(renames, { vec: "Вектор", star: "Звезда", poly: "Многоугольник", ell: "Эллипс", bool: "Булева операция" });
  for (const next of Object.values(renames)) assert.ok(/^[А-ЯЁ]/.test(next), next);
});
