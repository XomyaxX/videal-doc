import { test } from "node:test";
import assert from "node:assert/strict";
import Konva from "konva";
import { shadowView } from "./effects";
import { syncShadows } from "./shadow-sync";

test("QA P1-4: тень ставится на фигуры узла (Group Konva тень не рисует), хит и внутренняя тень без тени", () => {
  const g = new Konva.Group({ shadowColor: "red" });
  const rect = new Konva.Rect({ width: 60, height: 40, fill: "#ccc" });
  const hit = new Konva.Rect({ width: 60, height: 40, name: "vd-hit" });
  const inner = new Konva.Shape({ name: "vd-fx-inner" });
  const flip = new Konva.Group();
  const text = new Konva.Circle({ radius: 10, fill: "#333" });
  flip.add(text);
  g.add(hit, rect, inner, flip);
  const sh = shadowView({ type: "drop-shadow", x: 20, y: 20, blur: 4, spread: 0, color: "#000000", opacity: 0.9 } as never);
  assert.equal(syncShadows(g, sh), true);
  for (const s of [rect, text]) {
    assert.equal(s.shadowEnabled(), true);
    assert.equal(s.shadowOffsetX(), 20);
    assert.equal(s.shadowOffsetY(), 20);
    assert.equal(s.shadowBlur(), 2);
    assert.equal(s.shadowOpacity(), 0.9);
  }
  assert.equal(hit.getAttr("shadowColor"), undefined);
  assert.equal(inner.getAttr("shadowColor"), undefined);
  assert.equal(syncShadows(g, sh), false, "повтор без изменений — без лишней перерисовки");
  // фигура, появившаяся позже (как текст после загрузки шрифта)
  const late = new Konva.Ellipse({ radiusX: 5, radiusY: 3, fill: "#333" });
  flip.add(late);
  assert.equal(syncShadows(g, sh), true);
  assert.equal(late.shadowEnabled(), true);
  // эффект убрали
  assert.equal(syncShadows(g, null), true);
  assert.equal(rect.shadowEnabled(), false);
  assert.equal(syncShadows(g, null), false);
});
