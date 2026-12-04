import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  childrenOf,
  defaultNode,
  docToSnapshot,
  indicesBetween,
  initDesignDoc,
  insertNodes,
  lastChildIndex,
  newUndoManager,
} from "../../canvas-ydoc";
import { commitLocal, freshIndex } from "./api";
import { DEVICE_KINDS, mockupLayout, wrapInMockup, type DeviceKind, type MockLayout } from "./mockup";

function inside(lay: MockLayout) {
  assert.equal(lay.screenW, 200);
  assert.equal(lay.screenH, 120);
  assert.ok(lay.screenX >= 0 && lay.screenY >= 0);
  assert.ok(lay.screenX + lay.screenW <= lay.outerW + 0.02);
  assert.ok(lay.screenY + lay.screenH <= lay.outerH + 0.02);
  assert.ok(lay.outerW > lay.screenW && lay.outerH > lay.screenH);
  const body = lay.parts[0];
  assert.equal(body.fillRule, "evenodd");
  assert.equal(body.path.split("Z").length - 1, 2);
}

test("рамки пяти устройств: экран равен слою, детали не залезают на экран", () => {
  const seen = new Set<string>();
  for (const kind of DEVICE_KINDS) {
    const lay = mockupLayout(kind, 200, 120);
    assert.ok(lay);
    inside(lay!);
    assert.equal(mockupLayout(kind, 200, 120)?.parts[0].path, lay!.parts[0].path);
    seen.add(lay!.parts[0].path);
  }
  assert.equal(seen.size, DEVICE_KINDS.length);
  assert.equal(mockupLayout("phone", 4, 40), null);

  const phone = mockupLayout("phone", 180, 320)!;
  const cam = phone.parts.find((p) => p.name === "Камера")!;
  const bar = phone.parts.find((p) => p.name === "Полоска")!;
  assert.ok(cam.y + cam.h < phone.screenY);
  assert.ok(bar.y >= phone.screenY + phone.screenH - 0.02);

  const android = mockupLayout("android", 200, 120)!;
  const lens = android.parts.find((p) => p.name === "Камера")!;
  assert.ok(lens.y + lens.h < android.screenY);

  const laptop = mockupLayout("laptop", 200, 120)!;
  const deck = laptop.parts.find((p) => p.name === "Основание")!;
  assert.ok(deck.y >= laptop.screenY + laptop.screenH - 0.02);
  assert.ok(deck.w > laptop.screenW);

  const monitor = mockupLayout("monitor", 200, 120)!;
  const foot = monitor.parts.find((p) => p.name === "Подставка")!;
  assert.ok(foot.y >= monitor.screenY + monitor.screenH);

  const browser = mockupLayout("browser", 200, 120)!;
  const dots = browser.parts.filter((p) => p.name === "Кнопка");
  const addr = browser.parts.find((p) => p.name === "Адрес")!;
  assert.equal(dots.length, 3);
  assert.ok(dots.every((d) => d.y + d.h <= browser.screenY + 0.02));
  assert.ok(addr.y + addr.h <= browser.screenY + 0.02);
});

test("обёртка сохраняет размер картинки и снимается одним undo", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const photo = defaultNode("image", { parentId: pageId, x: 40, y: 70, w: 120, h: 90, assetId: "asset-1", name: "Кадр" });
  const locked = defaultNode("frame", { parentId: pageId, x: 10, y: 10, w: 80, h: 60, locked: true });
  commitLocal(doc, () => {
    const idx = indicesBetween(lastChildIndex(freshIndex(doc), pageId), null, 2);
    photo.index = idx[0];
    locked.index = idx[1];
    insertNodes(doc, [photo, locked], LOCAL_ORIGIN);
  });
  um.stopCapturing();
  const before = um.undoStack.length;
  assert.equal(wrapInMockup(doc, locked.id, "phone", () => um.stopCapturing()), null);
  assert.equal(freshIndex(doc).byId[locked.id].parentId, pageId);

  const groupId = wrapInMockup(doc, photo.id, "laptop" as DeviceKind, () => um.stopCapturing());
  assert.ok(groupId);
  assert.equal(um.undoStack.length, before + 1);
  const snap = () => docToSnapshot(doc).nodes;
  const group = snap()[groupId!];
  const shot = snap()[photo.id];
  const lay = mockupLayout("laptop", 120, 90)!;
  assert.equal(group.pluginKind, "mockup");
  assert.equal(group.mockDevice, "laptop");
  assert.equal(group.parentId, pageId);
  assert.equal(shot.parentId, groupId);
  assert.equal(shot.w, 120);
  assert.equal(shot.h, 90);
  assert.equal(shot.assetId, "asset-1");
  assert.equal(shot.x, lay.screenX);
  assert.equal(shot.y, lay.screenY);
  assert.ok(Math.abs(group.x + shot.x - 40) < 0.02);
  assert.ok(Math.abs(group.y + shot.y - 70) < 0.02);
  const kids = childrenOf(freshIndex(doc), groupId!);
  assert.equal(kids.length, lay.parts.length + 1);
  assert.equal(kids[kids.length - 1].id, photo.id);
  assert.ok(kids.slice(0, -1).every((n) => n.type === "vector" && typeof n.path === "string" && n.path.includes("M")));

  um.undo();
  assert.equal(snap()[photo.id].parentId, pageId);
  assert.equal(snap()[photo.id].x, 40);
  assert.equal(snap()[photo.id].y, 70);
  assert.equal(snap()[groupId!], undefined);
  um.redo();
  assert.equal(docToSnapshot(doc).nodes[photo.id].parentId, groupId);
  assert.equal(docToSnapshot(doc).nodes[photo.id].assetId, "asset-1");
});
