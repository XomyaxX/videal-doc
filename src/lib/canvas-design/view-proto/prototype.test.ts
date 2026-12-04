import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildTransitions,
  fitPresent,
  flowEdges,
  framesOnPage,
  linkRecord,
  normalizeUrl,
  openableUrl,
  presentClick,
  presentEntry,
  presentFrames,
  presentLinear,
  presentLinearCursor,
  reactionSource,
  readLink,
  resolveStart,
  type ProtoNode,
  type PrototypeLink,
} from "./prototype";

function node(partial: ProtoNode): ProtoNode {
  return partial;
}

const page: ProtoNode = { id: "p", type: "page", parentId: null, index: "a0", name: "Страница" };
const page2: ProtoNode = { id: "p2", type: "page", parentId: null, index: "a1" };
const f1: ProtoNode = { id: "f1", type: "frame", parentId: "p", index: "a1", name: "Экран 1" };
const f1a: ProtoNode = { id: "f1a", type: "frame", parentId: "f1", index: "a0", name: "Вложенный" };
const f2: ProtoNode = { id: "f2", type: "frame", parentId: "p", index: "a0", name: "Экран 2" };
const foreign: ProtoNode = { id: "ff", type: "frame", parentId: "p2", index: "a0", prototype: { action: "navigate", targetId: "f1" } };

function doc(extra: ProtoNode[] = []): ProtoNode[] {
  return [page, page2, f1, f1a, f2, foreign, ...extra];
}

test("чтение реакции отбрасывает мусор и чужой триггер", () => {
  assert.equal(readLink(null), null);
  assert.equal(readLink({ action: "fly" }), null);
  assert.equal(readLink({ trigger: "hover", action: "back" }), null);
  const link = readLink({ action: "navigate", targetId: " f2 ", animation: "nope" });
  assert.deepEqual(link, { action: "navigate", targetId: "f2", url: null, animation: "instant" });
  const stored: PrototypeLink = { action: "back", targetId: null, url: null, animation: "slide" };
  assert.deepEqual(readLink(linkRecord(stored)), stored);
});

test("адрес только http(s)", () => {
  assert.equal(openableUrl("javascript:alert(1)"), null);
  assert.equal(normalizeUrl("javascript:alert(1)"), "");
  assert.equal(normalizeUrl("vidial-media.ru/a"), "https://vidial-media.ru/a");
  assert.equal(normalizeUrl("http://example.com/x"), "http://example.com/x");
  assert.equal(normalizeUrl("   "), "");
});

test("фреймы страницы в порядке дерева, чужая страница не входит", () => {
  assert.deepEqual(framesOnPage(doc(), "p").map((f) => f.id), ["f2", "f1", "f1a"]);
  assert.deepEqual(framesOnPage(doc(), "p2").map((f) => f.id), ["ff"]);
  assert.equal(resolveStart(doc(), "p", "нет"), "f2");
  assert.equal(resolveStart(doc(), "p", "f1"), "f1");
  assert.equal(resolveStart(doc(), "empty", null), null);
});

test("граф: переход к фрейму, назад, ссылка и битая цель", () => {
  const nodes = doc([
    node({ id: "b", type: "rect", parentId: "f1", index: "a0", prototype: linkRecord({ action: "navigate", targetId: "f2", url: null, animation: "dissolve" }) }),
    node({ id: "bk", type: "rect", parentId: "f2", index: "a0", prototype: { trigger: "click", action: "back", animation: "slide" } }),
    node({ id: "u", type: "text", parentId: "f1", index: "a1", prototype: { action: "url", url: "https://vidial-media.ru", animation: "instant" } }),
    node({ id: "bad", type: "rect", parentId: "f1", index: "a2", prototype: { action: "navigate", targetId: "missing" } }),
    node({ id: "js", type: "rect", parentId: "f1", index: "a3", prototype: { action: "url", url: "javascript:alert(1)" } }),
    node({ id: "junk", type: "rect", parentId: "f1", index: "a4", prototype: { action: "drag" } }),
  ]);
  const transitions = buildTransitions(nodes, "p");
  assert.deepEqual(flowEdges(transitions), [{ fromId: "b", toId: "f2", animation: "dissolve" }]);
  const by = Object.fromEntries(transitions.map((t) => [t.fromId, t]));
  assert.equal(by.bk.action, "back");
  assert.equal(by.bk.broken, false);
  assert.equal(by.u.url, "https://vidial-media.ru/");
  assert.equal(by.bad.broken, true);
  assert.equal(by.bad.targetId, null);
  assert.equal(by.js.broken, true);
  assert.equal(by.junk, undefined);
  assert.equal(transitions.some((t) => t.fromId === "ff"), false);
});

test("клик идёт по графу и возвращается назад", () => {
  const nodes = doc([
    node({ id: "b", type: "rect", parentId: "f1", index: "a0", prototype: { action: "navigate", targetId: "f1a", animation: "slide" } }),
    node({ id: "bk", type: "rect", parentId: "f1a", index: "a0", prototype: { action: "back", animation: "dissolve" } }),
    node({ id: "u", type: "text", parentId: "f1", index: "a1", prototype: { action: "url", url: "https://vidial-media.ru" } }),
    node({ id: "bad", type: "rect", parentId: "f1", index: "a2", prototype: { action: "navigate", targetId: "missing" } }),
  ]);
  const transitions = buildTransitions(nodes, "p");
  const start = resolveStart(nodes, "p", "f1");
  assert.equal(start, "f1");
  let cursor = { frameId: start!, stack: [] as string[] };
  const go = presentClick(cursor, "b", transitions);
  assert.ok(go);
  assert.equal(go.cursor.frameId, "f1a");
  assert.deepEqual(go.cursor.stack, ["f1"]);
  assert.equal(go.animation, "slide");
  assert.equal(go.openUrl, null);
  const back = presentClick(go.cursor, "bk", transitions);
  assert.deepEqual(back?.cursor, cursor);
  assert.equal(back?.animation, "dissolve");
  const empty = presentClick(cursor, "bk", transitions);
  assert.deepEqual(empty?.cursor, cursor);
  const url = presentClick(cursor, "u", transitions);
  assert.equal(url?.openUrl, "https://vidial-media.ru/");
  assert.equal(url?.cursor.frameId, "f1");
  const broken = presentClick(cursor, "bad", transitions);
  assert.deepEqual(broken?.cursor, cursor);
  assert.equal(broken?.openUrl, null);
  assert.equal(presentClick(cursor, "нет", transitions), null);
  cursor = go.cursor;
  const same = presentClick(cursor, "b", buildTransitions([
    ...nodes.filter((n) => n.id !== "b"),
    node({ id: "b", type: "rect", parentId: "f1", index: "a0", prototype: { action: "navigate", targetId: "f1a" } }),
  ], "p"));
  assert.equal(same?.cursor.frameId, "f1a");
  assert.equal(same?.cursor.stack.length, 1);
});

test("показ: порядок экранов, края и сброс стопки", () => {
  const nodes: ProtoNode[] = [
    page,
    { id: "right", type: "frame", parentId: "p", index: "a0", x: 400, y: 0, name: "Справа" },
    { id: "left", type: "frame", parentId: "p", index: "a1", x: 10, y: 20, name: "Слева" },
    { id: "hide", type: "frame", parentId: "p", index: "a2", x: 0, y: 0, visible: false },
    { id: "inner", type: "frame", parentId: "left", index: "a0", x: 0, y: 0 },
  ];
  assert.deepEqual(presentFrames(nodes, "p").map((f) => f.id), ["left", "right"]);
  assert.equal(presentLinear(["left", "right"], "left", 1), "right");
  assert.equal(presentLinear(["left", "right"], "left", -1), null);
  assert.equal(presentLinear(["left", "right"], "right", 1), null);
  assert.equal(presentLinear(["left", "right"], "inner", 1), "left");
  assert.equal(presentLinear([], "left", 1), null);
  const stepped = presentLinearCursor({ frameId: "left", stack: ["old"] }, ["left", "right"], 1);
  assert.deepEqual(stepped, { frameId: "right", stack: [] });
  assert.equal(presentLinearCursor({ frameId: "right", stack: ["old"] }, ["left", "right"], 1), null);
  assert.deepEqual(presentEntry([{ ...page, prototypeStart: "inner" }, ...nodes.slice(1)]), { pageId: "p", frameId: "inner" });
  assert.equal(presentEntry([page2]), null);
});

test("показ: клик попадает в реакцию предка, пустое место — нет", () => {
  const nodes = doc([
    node({ id: "b", type: "rect", parentId: "f1", index: "a0", prototype: { action: "navigate", targetId: "f2" } }),
    node({ id: "kid", type: "rect", parentId: "b", index: "a0" }),
  ]);
  const transitions = buildTransitions(nodes, "p");
  assert.equal(reactionSource(nodes, "kid", transitions), "b");
  assert.equal(reactionSource(nodes, "b", transitions), "b");
  assert.equal(reactionSource(nodes, "f1", transitions), null);
  assert.equal(reactionSource(nodes, null, transitions), null);
});

test("фрейм вписывается в окно по центру", () => {
  assert.deepEqual(fitPresent({ x: 0, y: 0, w: 100, h: 50 }, { w: 200, h: 200 }, 0), { scale: 2, x: 0, y: 50 });
  const tight = fitPresent({ x: 0, y: 0, w: 400, h: 200 }, { w: 100, h: 100 }, 0);
  assert.equal(tight.scale, 0.25);
});

test("QA C-7: показ открывается с текущей страницы и её стартового фрейма", async () => {
  const { presentEntry, presentHref, readPresentPage } = await import("./prototype");
  const nodes: ProtoNode[] = [
    { id: "p8", type: "page", parentId: null, index: "a0", x: 0, y: 0, name: "Страница 8" },
    { id: "f5", type: "frame", parentId: "p8", index: "a0", x: 0, y: 0, name: "Фрейм 5" },
    { id: "p10", type: "page", parentId: null, index: "a1", x: 0, y: 0, name: "Страница 10", prototypeStart: "f1" },
    { id: "f2", type: "frame", parentId: "p10", index: "a0", x: 0, y: 0, name: "Фрейм 2" },
    { id: "f1", type: "frame", parentId: "p10", index: "a1", x: 500, y: 0, name: "Фрейм 1" },
    { id: "empty", type: "page", parentId: null, index: "a2", x: 0, y: 0 },
  ];
  assert.deepEqual(presentEntry(nodes, { pageId: "p10" }), { pageId: "p10", frameId: "f1" });
  assert.deepEqual(presentEntry(nodes), { pageId: "p8", frameId: "f5" }, "без страницы — как раньше");
  assert.deepEqual(presentEntry(nodes, { pageId: "empty" }), { pageId: "p8", frameId: "f5" }, "пустая страница — первая с фреймами");
  assert.deepEqual(presentEntry(nodes, { pageId: "f2" }), { pageId: "p8", frameId: "f5" }, "не страница — игнор");
  assert.equal(presentHref("c1", "p10"), "/canvas/c1/present?page=p10");
  assert.equal(presentHref("c1", null), "/canvas/c1/present");
  assert.equal(readPresentPage("p10"), "p10");
  assert.equal(readPresentPage(["p10", "x"]), "p10");
  assert.equal(readPresentPage("../x"), null);
  assert.equal(readPresentPage(undefined), null);
});
