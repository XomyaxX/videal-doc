import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { buildIndex, defaultNode, docToSnapshot, initDesignDoc, newUndoManager, type NodeData } from "../../canvas-ydoc";
import { freshIndex } from "./api";
import { ARC_EM, arcNodes, arcParamsFromNode, insertArc, layoutArc, resolveWidths, selectedArcGroup, updateArc } from "./arc";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test("раскладка: одна буква сверху смотрит вверх, две буквы по арке и по нижней дуге", () => {
  const one = layoutArc({ text: "A", radius: 100, angle: 180, direction: "cw", fontSize: 10 }, [5.6]);
  assert.equal(one.glyphs.length, 1);
  near(one.glyphs[0].cx, one.w / 2);
  near(one.glyphs[0].cy, one.h / 2);
  near(one.circle.y - one.glyphs[0].cy, 100);
  near(one.glyphs[0].rotation, 0);
  assert.equal(one.glyphs[0].w, 5.6);
  assert.equal(one.glyphs[0].h, 12);

  const arch = layoutArc({ text: "AB", radius: 100, angle: 180, direction: "cw", fontSize: 10 }, [5.6, 5.6]);
  const [a, b] = arch.glyphs;
  near(a.cx - b.cx, -100 * Math.SQRT2);
  near(a.cy, b.cy);
  assert.ok(a.cy < arch.circle.y);
  near(a.rotation, -45);
  near(b.rotation, 45);

  const bowl = layoutArc({ text: "AB", radius: 100, angle: 180, direction: "ccw", fontSize: 10 }, [5.6, 5.6]);
  near(bowl.glyphs[0].cx - bowl.glyphs[1].cx, -100 * Math.SQRT2);
  near(bowl.glyphs[0].cy, bowl.glyphs[1].cy);
  assert.ok(bowl.glyphs[0].cy > bowl.circle.y);
  near(bowl.glyphs[0].rotation, 45);
  near(bowl.glyphs[1].rotation, -45);

  const tight = layoutArc({ text: "AB", radius: 100, angle: 90, direction: "cw", fontSize: 10 }, [5.6, 5.6]);
  const spread = Math.abs(arch.glyphs[0].rotation - arch.glyphs[1].rotation);
  const spreadTight = Math.abs(tight.glyphs[0].rotation - tight.glyphs[1].rotation);
  assert.ok(spreadTight < spread);

  assert.deepEqual(layoutArc({ text: "" }).glyphs, []);
  near(resolveWidths(["Ж"], 100)[0], 100 * ARC_EM);
  const fallback = layoutArc({ text: "Ж", radius: 80, angle: 120, direction: "cw", fontSize: 100 });
  near(fallback.glyphs[0].w, 56);
  near(fallback.glyphs[0].rotation, 0);
});

test("группа хранит параметры, буквы — обычный text, выделение группы по потомку", () => {
  const nodes = arcNodes(
    { text: "Ок", radius: 90, angle: 120, direction: "ccw", fontSize: 16, color: "#112233" },
    [8, 8],
    {
      groupId: "g",
      parentId: "page",
      origin: { x: 10, y: 20 },
      groupIndex: "a0",
      letterIds: ["l0", "l1"],
      letterIndexes: ["a0", "a1"],
    },
  );
  assert.equal(nodes[0].type, "group");
  assert.equal(nodes[0].pluginKind, "arc-text");
  assert.equal(nodes[0].arcText, "Ок");
  assert.equal(nodes[0].arcDirection, "ccw");
  assert.equal(nodes[1].type, "text");
  assert.equal(nodes[1].text, "О");
  assert.equal(nodes[1].parentId, "g");
  assert.equal(nodes[2].text, "к");
  const ix = buildIndex(Object.fromEntries(nodes.map((n) => [n.id, n])));
  const page = defaultNode("page", { id: "page", index: "a0" });
  const withPage = buildIndex({ page, ...Object.fromEntries(nodes.map((n) => [n.id, n])) });
  assert.equal(selectedArcGroup(withPage, ["l1"])?.id, "g");
  assert.equal(arcParamsFromNode(ix.byId.g)?.angle, 120);
  assert.equal(selectedArcGroup(withPage, ["page"]), null);
});

test("вставка и смена угла — по одному шагу undo", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  um.stopCapturing();
  const before = um.undoStack.length;
  const groupId = insertArc(doc, pageId, { x: 40, y: 50 }, { text: "AB", radius: 100, angle: 180, direction: "cw", fontSize: 10 }, [5.6, 5.6], () => um.stopCapturing());
  assert.ok(groupId);
  assert.equal(um.undoStack.length, before + 1);
  const snap = () => docToSnapshot(doc).nodes;
  assert.equal(snap()[groupId!].arcText, "AB");
  assert.equal(snap()[groupId!].x, 40);
  const letters = () => Object.values(snap()).filter((n) => n.parentId === groupId);
  assert.equal(letters().length, 2);
  assert.ok(letters().every((n) => n.type === "text"));
  const rot = letters().map((n) => n.rotation).sort((p, q) => p - q);
  near(rot[0], -45, 0.02);
  near(rot[1], 45, 0.02);

  assert.equal(updateArc(doc, groupId!, { text: "A", radius: 100, angle: 90, direction: "cw", fontSize: 10 }, [5.6], () => um.stopCapturing()), true);
  assert.equal(um.undoStack.length, before + 2);
  assert.equal(snap()[groupId!].arcAngle, 90);
  assert.equal(snap()[groupId!].arcText, "A");
  assert.equal(snap()[groupId!].x, 40);
  const left = Object.values(snap()).filter((n) => n.parentId === groupId);
  assert.equal(left.length, 1);
  near(left[0].rotation, 0, 0.02);

  um.undo();
  assert.equal(snap()[groupId!].arcText, "AB");
  assert.equal(Object.values(snap()).filter((n) => n.parentId === groupId).length, 2);
  um.undo();
  assert.equal(snap()[groupId!], undefined);
  um.redo();
  const again = Object.values(docToSnapshot(doc).nodes).find((n) => n.pluginKind === "arc-text") as NodeData;
  assert.equal(again.arcText, "AB");
  assert.equal(freshIndex(doc).byId[again.id].type, "group");
});
