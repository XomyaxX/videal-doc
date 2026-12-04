import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SECTION_COLOR,
  SECTION_COLORS,
  isSectionBg,
  newSectionPatch,
  nextSectionName,
  planSectionSync,
  sectionBgId,
  sectionColor,
  selectedSection,
  withSectionColor,
  type SectionElement,
} from "./canvas-moodboard-sections";
import { clickSelectFallback, type ClickElement } from "./canvas-moodboard-click";
import { mergeElements, sanitizeDoc } from "./canvas-doc";

let n = 0;
const el = (id: string, type: string, x: number, y: number, w: number, h: number, extra: Partial<SectionElement> = {}): SectionElement => ({
  id, type, x, y, width: w, height: h, angle: 0, isDeleted: false, locked: false, frameId: null, name: null,
  backgroundColor: "transparent", version: 1, versionNonce: ++n, customData: null, groupIds: [], ...extra,
});
const frame = (id: string, color: string | null, extra: Partial<SectionElement> = {}) =>
  el(id, "frame", 0, 0, 400, 300, { name: "Секция 1", customData: color ? { vdSection: { color } } : null, ...extra });
const mk = (f: SectionElement, color: string) => el("tmp", "rectangle", f.x, f.y, f.width, f.height, { backgroundColor: color });
const opts = { now: 1, rnd: () => 0.5 };
const live = (els: SectionElement[] | null) => (els ?? []).filter((e) => !e.isDeleted);

test("п.59: цвет секции — палитра FigJam, «без цвета» в конце, проверка формата", () => {
  assert.equal(SECTION_COLORS.at(-1)!.bg, null);
  assert.equal(sectionColor(frame("f", "#FFE3E3")), "#ffe3e3");
  assert.equal(sectionColor(frame("f", "red")), null);
  assert.equal(sectionColor(frame("f", null)), null);
  assert.equal(sectionColor(el("r", "rectangle", 0, 0, 1, 1, { customData: { vdSection: { color: "#ffe3e3" } } })), null);
});

test("п.59: новая секция получает цвет по умолчанию и имя «Секция N»", () => {
  const scene = [frame("a", "#ffe3e3", { name: "Секция 2" }), el("b", "frame", 0, 0, 1, 1, { name: "Секция 7", isDeleted: true })];
  assert.equal(nextSectionName(scene), "Секция 3");
  const p = newSectionPatch(el("n", "frame", 0, 0, 10, 10), scene)!;
  assert.deepEqual(p.customData, { vdSection: { color: DEFAULT_SECTION_COLOR } });
  assert.equal(p.name, "Секция 3");
  assert.equal(newSectionPatch(el("n", "frame", 0, 0, 10, 10, { name: "Идеи" }), scene)!.name, "Идеи");
  assert.equal(newSectionPatch(frame("x", "#d0ebff"), scene), null, "уже размечена");
  assert.equal(newSectionPatch(el("r", "rectangle", 0, 0, 1, 1), scene), null);
});

test("п.59: у цветной секции появляется фон ниже секции и детей, идемпотентно", () => {
  const scene = [el("o", "rectangle", 900, 0, 10, 10), frame("f", "#d3f9d8"), el("c", "rectangle", 10, 10, 50, 50, { frameId: "f" })];
  const out = planSectionSync(scene, mk, opts)!;
  assert.deepEqual(out.map((e) => e.id), ["o", sectionBgId("f"), "f", "c"]);
  const bg = out[1];
  assert.ok(isSectionBg(bg));
  assert.equal(bg.backgroundColor, "#d3f9d8");
  assert.equal(bg.frameId, "f");
  assert.equal(bg.locked, true);
  assert.deepEqual([bg.x, bg.y, bg.width, bg.height], [0, 0, 400, 300]);
  assert.equal(planSectionSync(out, mk, opts), null, "второй проход ничего не меняет");
});

test("п.59: секция без цвета (старые доски) — без фона", () => {
  assert.equal(planSectionSync([frame("f", null), el("c", "rectangle", 1, 1, 5, 5, { frameId: "f" })], mk, opts), null);
});

test("п.59: перенос секции с детьми и смена размера — фон догоняет секцию", () => {
  const s0 = planSectionSync([frame("f", "#fff3bf"), el("c", "rectangle", 10, 10, 50, 50, { frameId: "f" })], mk, opts)!;
  // Excalidraw тащит секцию вместе с детьми (frameId), в т.ч. наш заблокированный фон; размер меняет только секции
  const moved = s0.map((e) => (e.id === "f" ? { ...e, x: 100, y: 50, width: 500, version: e.version + 1 } : e.frameId === "f" && !isSectionBg(e) ? { ...e, x: e.x + 100, y: e.y + 50 } : e));
  const s1 = planSectionSync(moved, mk, opts)!;
  const bg = s1.find(isSectionBg)!;
  assert.deepEqual([bg.x, bg.y, bg.width, bg.height], [100, 50, 500, 300]);
  assert.ok(bg.version > s0.find(isSectionBg)!.version);
  const child = s1.find((e) => e.id === "c")!;
  assert.deepEqual([child.x, child.y], [110, 60]);
});

test("п.59: смена цвета, «без цвета», undo/redo — фон сходится к состоянию секции", () => {
  const s0 = planSectionSync([frame("f", "#fff3bf")], mk, opts)!;
  const f0 = s0.find((e) => e.id === "f")!;
  const f1 = withSectionColor(f0, "#e5dbff", 1, () => 0.1);
  assert.equal(f1.version, f0.version + 1);
  const s1 = planSectionSync(s0.map((e) => (e.id === "f" ? f1 : e)), mk, opts)!;
  assert.equal(s1.find(isSectionBg)!.backgroundColor, "#e5dbff");
  // undo: Excalidraw вернул прежнюю секцию (customData) — фон снова жёлтый
  const s2 = planSectionSync(s1.map((e) => (e.id === "f" ? { ...f0, version: f1.version + 1 } : e)), mk, opts)!;
  assert.equal(s2.find(isSectionBg)!.backgroundColor, "#fff3bf");
  // «без цвета» — фон помечен удалённым
  const s3 = planSectionSync(s2.map((e) => (e.id === "f" ? withSectionColor(e, null) : e)), mk, opts)!;
  assert.equal(live(s3).some(isSectionBg), false);
  assert.equal(s3.find(isSectionBg)!.isDeleted, true);
  // redo цвета — тот же фон оживает (тот же id, без дублей)
  const s4 = planSectionSync(s3.map((e) => (e.id === "f" ? withSectionColor(e, "#ffdeeb") : e)), mk, opts)!;
  assert.equal(s4.filter(isSectionBg).length, 1);
  assert.equal(live(s4).find(isSectionBg)!.backgroundColor, "#ffdeeb");
});

test("п.59: удаление секции — фон удалён; дубликат фона с чужим id — удалён, у копии свой фон", () => {
  const s0 = planSectionSync([frame("f", "#c3fae8")], mk, opts)!;
  const del = planSectionSync(s0.map((e) => (e.id === "f" ? { ...e, isDeleted: true } : e)), mk, opts)!;
  assert.equal(live(del).length, 0);
  // Ctrl+D: Excalidraw копирует секцию и её детей (фон тоже, с новым id и frameId копии)
  const bg = s0.find(isSectionBg)!;
  const dup = [...s0, { ...frame("f2", "#c3fae8"), x: 500 }, { ...bg, id: "zzz", frameId: "f2", x: 500 }];
  const s1 = planSectionSync(dup, mk, opts)!;
  assert.equal(s1.find((e) => e.id === "zzz")!.isDeleted, true);
  const bg2 = live(s1).find((e) => e.id === sectionBgId("f2"))!;
  assert.equal(bg2.x, 500);
  assert.equal(live(s1).filter(isSectionBg).length, 2);
});

test("п.59: ребёнка отправили на задний план — фон опускается под него", () => {
  const s0 = planSectionSync([frame("f", "#d0ebff"), el("c", "rectangle", 10, 10, 5, 5, { frameId: "f" })], mk, opts)!;
  const c = s0.find((e) => e.id === "c")!;
  const back = [c, ...s0.filter((e) => e.id !== "c")];
  const s1 = planSectionSync(back, mk, opts)!;
  assert.deepEqual(s1.map((e) => e.id), [sectionBgId("f"), "c", "f"]);
  assert.equal(s1[0].index, null, "индекс пересчитает Excalidraw");
});

test("п.59: секция в процессе создания (skip) не трогается", () => {
  assert.equal(planSectionSync([frame("f", "#d0ebff")], mk, { ...opts, skip: new Set(["f"]) }), null);
});

test("п.59: клик по фону цветной секции выделяет секцию (п.5), а не упирается в фон", () => {
  const s0 = planSectionSync([frame("f", "#d0ebff")], mk, opts)! as unknown as ClickElement[];
  const pick = clickSelectFallback(s0, { x: 200, y: 150 });
  assert.deepEqual(Object.keys(pick!.selectedElementIds), ["f"]);
});

test("п.59: сохранение/загрузка и слияние соавторов сохраняют цвет и фон", () => {
  const s0 = planSectionSync([frame("f", "#ffe8cc"), el("c", "rectangle", 10, 10, 5, 5, { frameId: "f" })], mk, opts)!;
  const doc = sanitizeDoc(JSON.parse(JSON.stringify({ elements: s0, appState: {} })));
  const back = doc.elements as unknown as SectionElement[];
  assert.equal(sectionColor(back.find((e) => e.id === "f")!), "#ffe8cc");
  assert.equal(planSectionSync(back, mk, opts), null, "после загрузки всё уже сходится");
  // два соавтора одновременно пересчитали фон в одинаковое значение — после слияния один фон, тот же цвет
  const a = s0.map((e) => (isSectionBg(e) ? { ...e, version: 9, versionNonce: 1 } : e));
  const b = s0.map((e) => (isSectionBg(e) ? { ...e, version: 9, versionNonce: 2 } : e));
  const m = mergeElements(a as never, b as never) as unknown as SectionElement[];
  assert.equal(m.filter(isSectionBg).length, 1);
  assert.equal(planSectionSync(m, mk, opts), null);
});

test("п.59: палитра показывается только для одной выделенной секции", () => {
  const s = [frame("f", "#ffe8cc"), el("r", "rectangle", 0, 0, 1, 1)];
  assert.equal(selectedSection(s, ["f"])!.id, "f");
  assert.equal(selectedSection(s, ["r"]), null);
  assert.equal(selectedSection(s, ["f", "r"]), null);
});
