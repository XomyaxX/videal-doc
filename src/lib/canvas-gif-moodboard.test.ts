import assert from "node:assert/strict";
import { test } from "node:test";
import { listMoodboardGifs } from "./canvas-gif-moodboard";

test("listMoodboardGifs: только GIF, animate по умолчанию вкл", () => {
  const items = listMoodboardGifs(
    [
      { id: "a", type: "image", fileId: "gif1", x: 10, y: 20, width: 100, height: 50, angle: 0 },
      { id: "b", type: "image", fileId: "jpg1", x: 0, y: 0, width: 10, height: 10 },
      { id: "c", type: "rectangle", fileId: "gif1", x: 0, y: 0, width: 10, height: 10 },
      { id: "d", type: "image", fileId: "gif2", x: 0, y: 0, width: 20, height: 20, customData: { gifAnimate: false } },
    ],
    (key) => key.startsWith("gif") ? { assetKey: key, mime: "image/gif", kind: "gif" } : { assetKey: key, mime: "image/jpeg", kind: "image" },
    { scrollX: 0, scrollY: 0, zoom: 1 },
    { left: 0, top: 0 },
    { left: 0, top: 0 },
  );
  assert.equal(items.length, 2);
  assert.equal(items[0].elementId, "a");
  assert.equal(items[0].animate, true);
  assert.equal(items[1].elementId, "d");
  assert.equal(items[1].animate, false);
  assert.equal(items[0].box.w, 100);
  assert.equal(items[0].box.h, 50);
});
