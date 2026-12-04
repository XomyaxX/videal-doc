import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  buildIndex,
  defaultNode,
  docToSnapshot,
  indicesBetween,
  initDesignDoc,
  insertNodes,
  lastChildIndex,
  newUndoManager,
  type NodeData,
  type NodeType,
} from "../../canvas-ydoc";
import { commitLocal, commitUpdate, freshIndex } from "./api";
import { replaceInText, replaceTextPatches } from "./find";

function node(id: string, type: NodeType, parentId: string | null, index: string, extra: Partial<NodeData> = {}): NodeData {
  return defaultNode(type, { id, parentId, index, ...extra });
}

test("замена: все вхождения, регистр, целое слово, буквальный поиск", () => {
  assert.equal(replaceInText("кот и кот", "кот", "пёс").text, "пёс и пёс");
  assert.equal(replaceInText("кот и кот", "кот", "пёс").count, 2);
  assert.equal(replaceInText("Кот", "кот", "пёс", { matchCase: true }).text, "Кот");
  assert.equal(replaceInText("Кот", "кот", "пёс", { matchCase: false }).text, "пёс");
  assert.equal(replaceInText("Ёж", "ёж", "лис", { matchCase: false }).text, "лис");

  const word = { matchCase: true, wholeWord: true };
  assert.equal(replaceInText("кот, котик и кот.", "кот", "пёс", word).text, "пёс, котик и пёс.");
  assert.equal(replaceInText("кот_дом", "кот", "пёс", word).text, "пёс_дом");
  assert.equal(replaceInText("123 12.", "12", "х", { wholeWord: true }).text, "123 х.");
  assert.equal(replaceInText("Котик и Кот,", "кот", "пёс", { matchCase: false, wholeWord: true }).text, "Котик и пёс,");

  assert.equal(replaceInText("a.b$", ".", "-").text, "a-b$");
  assert.equal(replaceInText("цена $n", "$", "").text, "цена n");
  assert.equal(replaceInText("a$b", "$", "$&").text, "a$&b");
  assert.equal(replaceInText("aaa", "aa", "b").text, "ba");
  assert.equal(replaceInText("a", "a", "aa").text, "aa");
  assert.equal(replaceInText("a", "a", "aa").count, 1);
  assert.equal(replaceInText("Рамка", "", "Х").text, "Рамка");
  assert.equal(replaceInText("İstanbul", "ist", "x", { matchCase: false }).text, "İstanbul");
});

test("область: страница не трогает чужую, документ трогает; замок пропускается; стикер входит", () => {
  const page = node("page", "page", null, "a0");
  const page2 = node("page2", "page", null, "a1");
  const frame = node("frame", "frame", "page", "a0");
  const body = node("body", "text", "frame", "a0", { text: "кот, котик и кот" });
  const note = node("note", "sticky", "page", "a1", { text: "Кот." });
  const hid = node("hid", "text", "page", "a2", { text: "кот", visible: false });
  const lock = node("lock", "text", "page", "a3", { text: "кот", locked: true });
  const arrow = node("arrow", "arrow", "page", "a4", { text: "кот" });
  const other = node("other", "text", "page2", "a0", { text: "кот на второй" });
  const ix = buildIndex(Object.fromEntries([page, page2, frame, body, note, hid, lock, arrow, other].map((n) => [n.id, n])));

  const onPage = replaceTextPatches(ix, "page", "page", "кот", "пёс", { matchCase: true, wholeWord: true });
  assert.deepEqual(onPage.patches, {
    body: { text: "пёс, котик и пёс" },
    hid: { text: "пёс" },
  });
  assert.equal(onPage.occurrences, 3);
  assert.equal(onPage.skippedLocked, 1);
  assert.equal("arrow" in onPage.patches, false);
  assert.equal("other" in onPage.patches, false);
  assert.equal("note" in onPage.patches, false);

  const folded = replaceTextPatches(ix, "page", "page", "кот", "пёс", { matchCase: false, wholeWord: true });
  assert.equal(folded.patches.note.text, "пёс.");
  assert.equal("other" in folded.patches, false);

  const doc = replaceTextPatches(ix, "document", "page", "кот", "пёс", { matchCase: true, wholeWord: true });
  assert.equal(doc.patches.other.text, "пёс на второй");
  assert.equal(doc.patches.body.text, "пёс, котик и пёс");

  assert.deepEqual(replaceTextPatches(ix, "page", "page", "", "х").patches, {});
  assert.deepEqual(replaceTextPatches(ix, "page", "", "кот", "пёс").patches, {});
  assert.equal(replaceTextPatches(ix, "page", "missing", "кот", "пёс").layers, 0);
});

test("запись текста одним undo, вторая страница и замок не меняются", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const page2 = defaultNode("page", { name: "Страница 2", index: "a1" });
  const here = defaultNode("text", { parentId: pageId, text: "кот и котик" });
  const there = defaultNode("text", { parentId: page2.id, text: "кот" });
  const locked = defaultNode("text", { parentId: pageId, text: "кот", locked: true });
  commitLocal(doc, () => {
    const idx = indicesBetween(lastChildIndex(freshIndex(doc), pageId), null, 2);
    here.index = idx[0];
    locked.index = idx[1];
    there.index = "a0";
    insertNodes(doc, [page2, here, there, locked], LOCAL_ORIGIN);
  });
  um.stopCapturing();
  const before = um.undoStack.length;
  const next = replaceTextPatches(freshIndex(doc), "page", pageId, "кот", "пёс", { wholeWord: true });
  assert.deepEqual(next.patches, { [here.id]: { text: "пёс и котик" } });
  assert.equal(next.skippedLocked, 1);
  commitUpdate(doc, next.patches, () => um.stopCapturing());
  assert.equal(um.undoStack.length, before + 1);
  const snap = () => docToSnapshot(doc).nodes;
  assert.equal(snap()[here.id].text, "пёс и котик");
  assert.equal(snap()[there.id].text, "кот");
  assert.equal(snap()[locked.id].text, "кот");
  um.undo();
  assert.equal(snap()[here.id].text, "кот и котик");
  um.redo();
  assert.equal(snap()[here.id].text, "пёс и котик");
});
