import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { buildIndex, defaultNode, docToSnapshot, initDesignDoc, newUndoManager } from "../../canvas-ydoc";
import { fitImageBox, insertPhoto, librarySearchUrl, parseLibraryPhotos, PHOTO_LIMIT, photoUploadName, selectedCanvasImage } from "./photos";

test("поиск идёт в библиотеку CRM и не зовёт внешний фотосток", () => {
  const url = librarySearchUrl("  кадр ");
  const q = new URL(url, "http://local").searchParams;
  assert.equal(q.get("kind"), "image");
  assert.equal(q.get("q"), "кадр");
  assert.equal(url.startsWith("/api/library?"), true);
  assert.equal(url.toLowerCase().includes("unsplash"), false);
});

test("разбор ответа: картинки холста, без папок, видео и чужих адресов", () => {
  const rows = [
    {
      id: "a",
      title: "Плакат",
      kind: "image",
      files: [
        { id: "f1", originalName: "плакат.png", mimeType: "image/png", fileUrl: "/api/library/a/file/f1", thumbUrl: "/api/library/a/file/f1?poster=1" },
        { id: "f2", originalName: "ролик.mp4", mimeType: "video/mp4", fileUrl: "/api/library/a/file/f2", thumbUrl: "" },
      ],
    },
    { id: "b", title: "Папка", kind: "folder", isFolder: true, fileUrl: "/api/library/b/file", mimeType: "image/png", originalName: "x.png" },
    { id: "c", title: "Чужое", kind: "image", mimeType: "image/jpeg", originalName: "stock.jpg", fileUrl: "https://images.unsplash.com/photo.jpg" },
    { id: "d", title: "Обложка", kind: "image", mimeType: "image/webp", originalName: "", fileUrl: "/api/library/d/file" },
  ];
  const extra = Array.from({ length: 30 }, (_, i) => ({
    id: `n${i}`,
    title: `Кадр ${i}`,
    kind: "image",
    mimeType: "image/jpeg",
    originalName: `k${i}.jpg`,
    fileUrl: `/api/library/n${i}/file`,
  }));
  const list = parseLibraryPhotos({ rows: [...rows, ...extra] });
  assert.equal(list.length, PHOTO_LIMIT);
  assert.equal(list[0].name, "плакат");
  assert.equal(list[0].fileUrl, "/api/library/a/file/f1");
  assert.equal(list[0].thumbUrl.includes("poster=1"), true);
  assert.equal(list.some((p) => p.itemId === "b" || p.itemId === "c"), false);
  assert.equal(list[1].itemId, "d");
  assert.equal(list[1].name, "Обложка");
  assert.equal(photoUploadName(list[1]), "Обложка.webp");
  assert.equal(list.some((p) => p.fileUrl.includes("unsplash")), false);
});

test("размер вставки: длинная сторона 800, мелкое не растёт", () => {
  assert.deepEqual(fitImageBox(1600, 800), { w: 800, h: 400 });
  assert.deepEqual(fitImageBox(100, 50), { w: 100, h: 50 });
  assert.deepEqual(fitImageBox(0, -1), { w: 400, h: 300 });
});

test("вставка одним undo; ярлык фона только у одного фото", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  um.stopCapturing();
  const before = um.undoStack.length;
  const id = insertPhoto(doc, pageId, { x: 12, y: 20 }, { assetId: "asset-9", w: 80, h: 40, name: "Плакат" }, () => um.stopCapturing());
  assert.equal(um.undoStack.length, before + 1);
  const snap = () => docToSnapshot(doc).nodes;
  assert.equal(snap()[id].type, "image");
  assert.equal(snap()[id].assetId, "asset-9");
  assert.equal(snap()[id].name, "Плакат");
  assert.equal(snap()[id].w, 80);
  assert.equal(snap()[id].parentId, pageId);
  assert.equal(snap()[id].x, 12);

  const other = defaultNode("image", { id: "other", parentId: pageId, assetId: "asset-2", name: "Второе" });
  const ix = buildIndex({ ...snap(), [other.id]: other });
  assert.equal(selectedCanvasImage(ix, [id])?.id, id);
  assert.equal(selectedCanvasImage(ix, [id, other.id]), null);
  assert.equal(selectedCanvasImage(ix, [pageId]), null);

  um.undo();
  assert.equal(docToSnapshot(doc).nodes[id], undefined);
  um.redo();
  assert.equal(docToSnapshot(doc).nodes[id].assetId, "asset-9");
});
