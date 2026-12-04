import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FRAME_PRESETS,
  FRAME_PRESET_GROUPS,
  clickFrameSize,
  framePresetById,
  matchFramePreset,
  readStoredPresetId,
} from "./frame-presets";

test("пресеты: четыре группы, уникальные id, целые стороны", () => {
  assert.deepEqual([...new Set(FRAME_PRESETS.map((preset) => preset.group))], [...FRAME_PRESET_GROUPS]);
  assert.equal(new Set(FRAME_PRESETS.map((preset) => preset.id)).size, FRAME_PRESETS.length);
  for (const preset of FRAME_PRESETS) {
    assert.equal(preset.w, Math.round(preset.w));
    assert.equal(preset.h, Math.round(preset.h));
    assert.ok(preset.w >= 1 && preset.h >= 1);
    assert.equal(framePresetById(preset.id)?.label, preset.label);
  }
  assert.equal(framePresetById("нет"), null);
  assert.equal(framePresetById(null), null);
});

test("размер фрейма совпадает с пресетом только целиком", () => {
  assert.equal(matchFramePreset(393, 852)?.id, "iphone-16");
  assert.equal(matchFramePreset(440, 956)?.id, "iphone-16-pro-max");
  assert.equal(matchFramePreset(392.6, 851.6)?.id, "iphone-16");
  assert.equal(matchFramePreset(852, 393), null);
  assert.equal(matchFramePreset(100, 100), null);
  assert.equal(matchFramePreset(1440, 1024)?.group, "Компьютер");
  assert.equal(matchFramePreset(198, 242)?.group, "Часы");
});

test("клик без протягивания берёт запомненный пресет, иначе 100×100", () => {
  assert.deepEqual(clickFrameSize("ipad"), { w: 768, h: 1024 });
  assert.deepEqual(clickFrameSize(null), { w: 100, h: 100 });
  assert.deepEqual(clickFrameSize("чужой"), { w: 100, h: 100 });
  assert.equal(readStoredPresetId("watch-41"), "watch-41");
  assert.equal(readStoredPresetId("нет"), null);
});
