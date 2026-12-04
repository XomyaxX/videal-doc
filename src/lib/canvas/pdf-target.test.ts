import { test } from "node:test";
import assert from "node:assert/strict";
import { resolvePdfTarget } from "./pdf-target";

const nodes = {
  p1: { type: "page", parentId: null, index: "a0" },
  p2: { type: "page", parentId: null, index: "a1" },
  f1: { type: "frame", parentId: "p1", index: "a0" },
  r1: { type: "rect", parentId: "p1", index: "a1" },
  r2: { type: "rect", parentId: "p2", index: "a0" },
  r3: { type: "ellipse", parentId: "p2", index: "a1" },
  f2b: { type: "frame", parentId: "p2", index: "a3" },
  f2a: { type: "frame", parentId: "p2", index: "a2" },
  hid: { type: "frame", parentId: "p2", index: "a4", visible: false },
  p3: { type: "page", parentId: null, index: "a2" },
  r4: { type: "rect", parentId: "p3", index: "a0" },
};

test("PDF: пустое тело — как раньше (все фреймы по умолчанию)", () => {
  assert.deepEqual(resolvePdfTarget(nodes, {}), {});
  assert.deepEqual(resolvePdfTarget(nodes, null), {});
});

test("PDF: страница 2 — её видимые фреймы по порядку слоёв, не страница 1", () => {
  assert.deepEqual(resolvePdfTarget(nodes, { rootId: "p2" }), { frameIds: ["f2a", "f2b"] });
});

test("PDF: страница без фреймов — один лист со всей страницей", () => {
  assert.deepEqual(resolvePdfTarget(nodes, { rootId: "p3" }), { frameIds: ["p3"] });
});

test("PDF: выделение объектов — один лист с этими узлами, картинки грузятся со страницы", () => {
  assert.deepEqual(resolvePdfTarget(nodes, { nodeIds: ["r2", "r3"] }), { frameIds: ["p2"], nodeIds: ["r2", "r3"] });
});

test("PDF: выделены только фреймы — лист на фрейм", () => {
  assert.deepEqual(resolvePdfTarget(nodes, { nodeIds: ["f2b", "f2a"] }), { frameIds: ["f2b", "f2a"] });
  assert.deepEqual(resolvePdfTarget(nodes, { rootId: "f1" }), { frameIds: ["f1"] });
});

test("PDF: чужие/несуществующие id игнорируются, старое {frameIds} работает", () => {
  assert.deepEqual(resolvePdfTarget(nodes, { nodeIds: ["nope", 5, "r1"] }), { frameIds: ["p1"], nodeIds: ["r1"] });
  assert.deepEqual(resolvePdfTarget(nodes, { frameIds: ["f1"] }), { frameIds: ["f1"] });
});

test("QA C-9: тело PDF — битый JSON и неверные типы → ошибка, пустое → первая страница", async () => {
  const { parsePdfBody, missingPdfTarget } = await import("./pdf-target");
  assert.deepEqual(parsePdfBody(""), { ok: true, body: {} });
  assert.deepEqual(parsePdfBody("  "), { ok: true, body: {} });
  for (const bad of ["{", "null", "[]", "\"x\"", "{\"rootId\":123}", "{\"rootId\":\"\"}", "{\"nodeIds\":\"x\"}", "{\"nodeIds\":[]}", "{\"nodeIds\":[1]}", "{\"frameIds\":{}}"]) {
    assert.equal(parsePdfBody(bad).ok, false, bad);
  }
  const ok = parsePdfBody("{\"rootId\":\"p1\",\"extra\":1}");
  assert.ok(ok.ok && ok.body.rootId === "p1");
  assert.equal(missingPdfTarget(nodes, { rootId: "p1" }), null);
  assert.equal(missingPdfTarget(nodes, {}), null);
  assert.match(missingPdfTarget(nodes, { rootId: "nope" }) ?? "", /rootId/);
  assert.match(missingPdfTarget(nodes, { nodeIds: ["x", "y"] }) ?? "", /nodeIds/);
  assert.equal(missingPdfTarget(nodes, { nodeIds: ["x", "f1"] }), null, "часть найдена — PDF из найденных");
});
