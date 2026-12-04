import { test } from "node:test";
import assert from "node:assert/strict";
import { MOODBOARD_DEFAULT_APPSTATE, ROUGHNESS_ARCHITECT } from "./canvas-moodboard-defaults";
import { sanitizeDoc, CANVAS_DOC_FORMAT } from "./canvas-doc";
import { CONNECTOR_APPSTATE } from "./canvas-moodboard-connectors";

test("п.61: новые фигуры ровные — currentItemRoughness 0 (architect)", () => {
  assert.equal(ROUGHNESS_ARCHITECT, 0);
  assert.deepEqual(MOODBOARD_DEFAULT_APPSTATE, { currentItemRoughness: 0 });
});

test("п.61: умолчание — личное состояние редактора, в общий документ не попадает и старые элементы не трогает", () => {
  const old = { id: "a", type: "rectangle", version: 3, versionNonce: 1, roughness: 1 };
  const doc = sanitizeDoc({ format: CANVAS_DOC_FORMAT, elements: [old], appState: { viewBackgroundColor: "#fff", ...MOODBOARD_DEFAULT_APPSTATE } });
  assert.equal("currentItemRoughness" in doc.appState, false);
  assert.equal(doc.elements[0].roughness, 1, "нарисованный «от руки» элемент остаётся как был");
});

test("п.61: не конфликтует с умолчаниями связей п.58", () => {
  const keys = Object.keys(CONNECTOR_APPSTATE);
  for (const k of Object.keys(MOODBOARD_DEFAULT_APPSTATE)) assert.equal(keys.includes(k), false, k);
});
