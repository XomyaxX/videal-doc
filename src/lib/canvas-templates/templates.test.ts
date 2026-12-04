import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { CATEGORY_LABEL, TEMPLATES, blockBounds, getTemplate, templatesIn, wrapText } from "./catalog";
import { buildBoardElements, centeredOrigin } from "./board";
import { buildDesignNodes, designDocFromTemplate } from "./design";
import { previewShapes, previewViewBox } from "./preview";
import { sanitizeDoc, CANVAS_DOC_FORMAT } from "../canvas-doc";
import { docToSnapshot, initDesignDoc, buildIndex, absBounds } from "../canvas-ydoc";
import { sectionColor, planSectionSync, type SectionElement } from "../canvas-moodboard-sections";

const seeded = (seed = 1) => {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
};

test("каталог: 8 шаблонов из AUDIT §3 п.8, id уникальны, все 4 фильтра непусты", () => {
  assert.deepEqual(
    TEMPLATES.map((t) => t.title),
    ["Список правок по сцене", "Мудборд персонажа", "Раскадровка 16:9", "Ретро", "Презентация клиента", "Канбан", "Карта пути", "Интро-шаблон соцсетей"],
  );
  assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, 8);
  for (const c of Object.keys(CATEGORY_LABEL) as (keyof typeof CATEGORY_LABEL)[]) assert.ok(templatesIn(c).length > 0, c);
  assert.equal(templatesIn("all").length, 8);
  assert.ok(TEMPLATES.some((t) => t.kind === "board") && TEMPLATES.some((t) => t.kind === "design"));
});

test("каталог: дети внутри своих секций, всё внутри габаритов шаблона", () => {
  for (const t of TEMPLATES) {
    const frames = new Map(t.blocks.filter((b) => b.t === "frame").map((b) => [b.t === "frame" ? b.key : "", b]));
    assert.equal(frames.size, t.blocks.filter((b) => b.t === "frame").length, `${t.id}: ключи секций уникальны`);
    for (const b of t.blocks) {
      const bb = blockBounds(b);
      assert.ok(bb.x >= 0 && bb.y >= 0 && bb.x + bb.w <= t.w + 1 && bb.y + bb.h <= t.h + 1, `${t.id}: блок вне шаблона ${JSON.stringify(bb)}`);
      if (b.t !== "frame" && b.in) {
        const f = frames.get(b.in);
        assert.ok(f, `${t.id}: нет секции ${b.in}`);
        const fb = blockBounds(f!);
        assert.ok(bb.x >= fb.x && bb.y >= fb.y && bb.x + bb.w <= fb.x + fb.w + 1 && bb.y + bb.h <= fb.y + fb.h + 1, `${t.id}: ${b.t} вне секции ${b.in}`);
      }
    }
  }
});

test("getTemplate: только известные id, мусор — null", () => {
  assert.equal(getTemplate("retro")?.title, "Ретро");
  for (const bad of ["", "nope", "../etc", "RETRO", 5, null, undefined, "a".repeat(80)]) assert.equal(getTemplate(bad), null);
});

test("мудборд: сцена проходит sanitizeDoc, id уникальны, всё ровное (roughness 0), индексы растут", () => {
  for (const t of TEMPLATES) {
    const els = buildBoardElements(t, { rnd: seeded(7), now: 1 });
    const doc = sanitizeDoc({ format: CANVAS_DOC_FORMAT, elements: els, appState: {} });
    assert.equal(doc.elements.length, els.length, `${t.id}: sanitizeDoc ничего не выкинул`);
    assert.equal(new Set(els.map((e) => e.id)).size, els.length);
    for (const e of els) assert.equal(e.roughness, 0, `${t.id}: ${e.type} рисованный`);
    for (let i = 1; i < els.length; i++) assert.ok(String(els[i].index) > String(els[i - 1].index), `${t.id}: индекс ${i}`);
  }
});

test("мудборд: подписи привязаны к контейнерам в обе стороны и идут сразу за ними; дети секций — с frameId", () => {
  for (const t of TEMPLATES) {
    const els = buildBoardElements(t, { rnd: seeded(3) });
    const byId = new Map(els.map((e) => [e.id, e]));
    els.forEach((e, i) => {
      if (e.type === "text" && e.containerId) {
        const box = byId.get(String(e.containerId))!;
        assert.ok(box, "контейнер есть");
        assert.deepEqual(box.boundElements, [{ type: "text", id: e.id }]);
        assert.equal(els[i - 1].id, box.id, "подпись сразу за контейнером");
        assert.equal(e.frameId, box.frameId, "подпись в той же секции");
        const cx = Number(e.x) + Number(e.width) / 2;
        assert.ok(Math.abs(cx - (Number(box.x) + Number(box.width) / 2)) < 1, "подпись по центру");
      }
      if (e.frameId) {
        const f = byId.get(String(e.frameId))!;
        assert.equal(f.type, "frame");
        assert.ok(els.indexOf(f) < i, "секция ниже своих детей");
      }
    });
  }
});

test("мудборд: секции получают цвет п.59, фон секции дорисовывает planSectionSync", () => {
  const t = getTemplate("retro")!;
  const els = buildBoardElements(t, { rnd: seeded(5) }) as unknown as SectionElement[];
  const frames = els.filter((e) => e.type === "frame");
  assert.equal(frames.length, 4);
  assert.deepEqual(frames.map((f) => f.name), ["Что было хорошо", "Что улучшить", "Идеи", "Действия"]);
  assert.deepEqual(frames.map((f) => sectionColor(f)), ["#d3f9d8", "#ffe3e3", "#fff3bf", "#d0ebff"]);
  let n = 0;
  const next = planSectionSync(els, (frame, color) => ({ ...frame, id: `${frame.id}-sbg`, type: "rectangle", backgroundColor: color, frameId: frame.id, customData: { vdSectionBg: frame.id }, version: 1, versionNonce: ++n } as SectionElement));
  assert.ok(next, "фон появился");
  assert.equal(next!.filter((e) => (e.customData as { vdSectionBg?: string } | undefined)?.vdSectionBg).length, 4);
});

test("мудборд: сдвиг dx/dy, вставка поверх afterIndex, центрирование по точке", () => {
  const t = getTemplate("kanban")!;
  const a = buildBoardElements(t, { rnd: seeded(1) });
  const b = buildBoardElements(t, { rnd: seeded(1), dx: 1000, dy: -500, afterIndex: "a5" });
  assert.equal(Number(b[0].x) - Number(a[0].x), 1000);
  assert.equal(Number(b[0].y) - Number(a[0].y), -500);
  assert.ok(b.every((e) => String(e.index) > "a5"));
  assert.deepEqual(centeredOrigin(t, { x: 0, y: 0 }), { dx: -t.w / 2, dy: -t.h / 2 });
  const c = buildBoardElements(t, { rnd: Math.random });
  assert.equal(new Set([...a, ...c].map((e) => e.id)).size, a.length + c.length, "две вставки — без совпадений id");
});

test("дизайн: новый файл из шаблона — одна страница, родители существуют, дети внутри фреймов", () => {
  for (const t of TEMPLATES) {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, designDocFromTemplate(t));
    const snap = docToSnapshot(doc);
    const nodes = Object.values(snap.nodes);
    const pages = nodes.filter((n) => n.type === "page");
    assert.equal(pages.length, 1);
    const ix = buildIndex(snap.nodes);
    for (const n of nodes) {
      if (n.type === "page") continue;
      assert.ok(n.parentId && snap.nodes[n.parentId], `${t.id}: родитель ${n.name}`);
      const parent = snap.nodes[n.parentId!];
      if (parent.type === "frame") {
        assert.ok(n.x >= 0 && n.y >= 0 && n.x + n.w <= parent.w + 1 && n.y + n.h <= parent.h + 1, `${t.id}: ${n.type} «${n.name}» вне фрейма ${parent.name}`);
      }
    }
    const frames = nodes.filter((n) => n.type === "frame");
    assert.equal(frames.length, t.blocks.filter((b) => b.t === "frame").length);
    // абсолютные координаты = координаты шаблона + отступ 120
    const first = t.blocks.find((b) => b.t === "frame");
    if (first && first.t === "frame") {
      const f = frames.find((n) => n.name === first.name)!;
      assert.deepEqual(absBounds(ix, f.id), { x: first.x + 120, y: first.y + 120, w: first.w, h: first.h });
    }
  }
});

test("дизайн: вставка в открытую страницу — поверх, со сдвигом, корни — на странице", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const t = getTemplate("social-intro")!;
  const { nodes, rootIds } = buildDesignNodes(t, { pageId, dx: 500, dy: 300, afterIndex: "a3" });
  assert.equal(rootIds.length, 3);
  for (const id of rootIds) {
    const n = nodes.find((x) => x.id === id)!;
    assert.equal(n.parentId, pageId);
    assert.ok(n.index > "a3");
  }
  const story = nodes.find((n) => n.name.startsWith("Stories"))!;
  assert.deepEqual([story.x, story.y, story.w, story.h], [500, 300, 540, 960]);
  const sticky = buildDesignNodes(getTemplate("retro")!, { pageId }).nodes.filter((n) => n.type === "sticky");
  assert.ok(sticky.length >= 6 && sticky.every((n) => typeof n.text === "string" && n.text.length > 0));
});

test("превью: фигуры для каждого шаблона, всё в пределах viewBox", () => {
  for (const t of TEMPLATES) {
    const shapes = previewShapes(t);
    assert.ok(shapes.length >= 5, t.id);
    const [vx, vy, vw, vh] = previewViewBox(t).split(" ").map(Number);
    for (const s of shapes) {
      const [x, y] = s.k === "rect" ? [s.x, s.y] : s.k === "ellipse" ? [s.cx, s.cy] : [s.x1, s.y1];
      assert.ok(x >= vx && y >= vy && x <= vx + vw && y <= vy + vh, `${t.id}: ${JSON.stringify(s)}`);
    }
  }
});

test("wrapText: перенос по словам, длинное слово режется, пустая строка остаётся", () => {
  assert.deepEqual(wrapText("раз два три", 1000, 20), ["раз два три"]);
  assert.ok(wrapText("раз два три четыре пять шесть", 120, 20).length > 1);
  assert.ok(wrapText("а".repeat(50), 100, 20).every((l) => l.length <= 8));
  assert.deepEqual(wrapText("a\n\nb", 1000, 20), ["a", "", "b"]);
});
