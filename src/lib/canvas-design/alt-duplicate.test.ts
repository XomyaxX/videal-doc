import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex, defaultNode, type NodeData } from "../canvas-ydoc";
import { duplicateInPlace } from "./alt-duplicate";

function scene() {
  const page = defaultNode("page", { id: "page", index: "a0", w: 2000, h: 2000 });
  const a = defaultNode("rect", { id: "a", parentId: "page", index: "a0", x: 10, y: 20, w: 50, h: 50 });
  const g = defaultNode("group", { id: "g", parentId: "page", index: "a1", x: 100, y: 0, w: 60, h: 60 });
  const k = defaultNode("ellipse", { id: "k", parentId: "g", index: "a0", x: 0, y: 0, w: 60, h: 60 });
  const top = defaultNode("rect", { id: "top", parentId: "page", index: "a2", x: 300, y: 0, w: 10, h: 10 });
  return buildIndex({ page, a, g, k, top } as Record<string, NodeData>);
}

test("волна 2 п.1: Alt-дубль — копия на месте оригинала, новые id, тот же родитель", () => {
  const ix = scene();
  const { nodes, rootIds } = duplicateInPlace(ix, ["a"]);
  assert.equal(rootIds.length, 1);
  const c = nodes.find((n) => n.id === rootIds[0])!;
  assert.notEqual(c.id, "a");
  assert.equal(c.parentId, "page");
  assert.equal(c.x, 10);
  assert.equal(c.y, 20);
  assert.equal(ix.byId.a.x, 10, "оригинал не меняется");
});

test("волна 2 п.1: копия сразу над оригиналом по z, ниже следующего соседа", () => {
  const ix = scene();
  const c = duplicateInPlace(ix, ["a"]).nodes[0];
  assert.ok(c.index > "a0" && c.index < "a1", c.index);
});

test("волна 2 п.1: группа копируется с детьми, дети смотрят на копию группы", () => {
  const ix = scene();
  const { nodes, rootIds } = duplicateInPlace(ix, ["g"]);
  assert.equal(nodes.length, 2);
  const kid = nodes.find((n) => n.id !== rootIds[0])!;
  assert.equal(kid.parentId, rootIds[0]);
  assert.equal(kid.type, "ellipse");
});

test("волна 2 п.1: выделение из нескольких — по копии на каждый корень; сдвиг для Ctrl+D задаётся явно", () => {
  const ix = scene();
  const { rootIds, nodes } = duplicateInPlace(ix, ["a", "top"], { dx: 10, dy: 10 });
  assert.equal(rootIds.length, 2);
  const byOrig = rootIds.map((id) => nodes.find((n) => n.id === id)!);
  assert.deepEqual(byOrig.map((n) => [n.x, n.y]).sort(), [[20, 30], [310, 10]].sort());
});
