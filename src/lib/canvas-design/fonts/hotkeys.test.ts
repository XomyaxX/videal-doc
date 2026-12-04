import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_TEXT_STYLE } from "@/lib/canvas-ydoc";
import { applyHotkeyPatch, hotkeyDir, hotkeyFocus, stepWeight, textHotkeyKind } from "./hotkeys";

const key = (patch: Partial<{ code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }>) => ({
  code: "Period",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...patch,
});

test("хоткеи кегля, веса, интерлиньяжа и трекинга", () => {
  assert.equal(textHotkeyKind(key({ ctrlKey: true, shiftKey: true })), "size");
  assert.equal(textHotkeyKind(key({ code: "Comma", metaKey: true, altKey: true })), "weight");
  assert.equal(textHotkeyKind(key({ code: "Comma", altKey: true, shiftKey: true })), "leading");
  assert.equal(textHotkeyKind(key({ altKey: true })), "tracking");
  assert.equal(textHotkeyKind(key({ ctrlKey: true })), null);
  assert.equal(hotkeyDir("Comma"), -1);
  assert.equal(hotkeyDir("Period"), 1);
});

test("фокус: поле текста или выделенный текст, не чужое поле", () => {
  assert.equal(hotkeyFocus({ editor: true, textSelected: false, typingElsewhere: false }), true);
  assert.equal(hotkeyFocus({ editor: false, textSelected: true, typingElsewhere: false }), true);
  assert.equal(hotkeyFocus({ editor: false, textSelected: true, typingElsewhere: true }), false);
  assert.equal(hotkeyFocus({ editor: false, textSelected: false, typingElsewhere: false }), false);
});

test("шаг веса и патч кегля, трекинга и интерлиньяжа", () => {
  assert.equal(stepWeight(400, 1), 500);
  assert.equal(stepWeight(400, -1), 300);
  assert.equal(stepWeight(100, -1), 100);
  assert.equal(stepWeight(900, 1), 900);
  assert.equal(stepWeight(450, 1), 500);
  const base = { ...DEFAULT_TEXT_STYLE, fontSize: 20, letterSpacing: 0, lineHeight: "auto" as const };
  assert.equal(applyHotkeyPatch(base, "size", 1).fontSize, 21);
  assert.equal(applyHotkeyPatch({ ...base, fontSize: 1000 }, "size", 1).fontSize, 1000);
  assert.equal(applyHotkeyPatch(base, "weight", 1).fontWeight, 500);
  assert.equal(applyHotkeyPatch(base, "tracking", 1).letterSpacing, 0.2);
  assert.deepEqual(applyHotkeyPatch(base, "leading", 1), { lineHeight: 25, lineHeightUnit: "px" });
  assert.deepEqual(applyHotkeyPatch({ ...base, lineHeight: 120, lineHeightUnit: "percent" }, "leading", 1), { lineHeight: 130, lineHeightUnit: "percent" });
  assert.deepEqual(applyHotkeyPatch({ ...base, lineHeight: 18, lineHeightUnit: "px" }, "leading", -1), { lineHeight: 17, lineHeightUnit: "px" });
});
