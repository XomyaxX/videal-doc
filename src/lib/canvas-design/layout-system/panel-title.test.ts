import { test } from "node:test";
import assert from "node:assert/strict";
import { panelTitle } from "./panel-title";

test("заголовок панели — имя типа по-русски", () => {
  assert.equal(panelTitle("rect"), "Прямоугольник");
  assert.equal(panelTitle("frame"), "Фрейм");
  assert.equal(panelTitle("text"), "Текст");
  assert.equal(panelTitle("component"), "Компонент");
  assert.equal(panelTitle("instance"), "Экземпляр");
  assert.equal(panelTitle("unknown-type"), "unknown-type");
});

test("QA C-6: у среза заголовок «Срез», у обычного прямоугольника — «Прямоугольник»", async () => {
  const { nodePanelTitle } = await import("./panel-title");
  assert.equal(nodePanelTitle({ type: "rect", slice: true }), "Срез");
  assert.notEqual(nodePanelTitle({ type: "rect" }), "Срез");
});
