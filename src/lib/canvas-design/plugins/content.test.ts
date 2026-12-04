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
import { collectTextTargets, contentPatches, contentValue, type ContentKind, type ContentLang } from "./content";

function node(id: string, type: NodeType, parentId: string | null, index: string, extra: Partial<NodeData> = {}): NodeData {
  return defaultNode(type, { id, parentId, index, ...extra });
}

function indexOf(nodes: NodeData[]) {
  return buildIndex(Object.fromEntries(nodes.map((n) => [n.id, n])));
}

function sampleTree() {
  const page = node("page", "page", null, "a0");
  const frame = node("f", "frame", "page", "a0");
  const t1 = node("t1", "text", "f", "a0", { text: "один" });
  const rect = node("r", "rect", "f", "a1");
  const group = node("g", "group", "f", "a2");
  const t2 = node("t2", "text", "g", "a0", { text: "два" });
  const sticky = node("s", "sticky", "g", "a1", { text: "стикер", locked: true });
  const t3 = node("t3", "text", "page", "a1", { text: "три" });
  return indexOf([page, frame, t1, rect, group, t2, sticky, t3]);
}

test("рыбный текст: язык, длина и разные соседние значения", () => {
  const ru = contentValue("lorem", "ru", 0);
  const en = contentValue("lorem", "en", 0);
  assert.match(ru, /[А-Яа-яЁё]/);
  assert.equal(/[А-Яа-яЁё]/.test(en), false);
  assert.notEqual(ru, contentValue("lorem", "ru", 1));
  assert.equal(contentValue("lorem", "ru", 8), ru);
  const sentence = contentValue("lorem", "ru", 0, "sentence");
  const paragraph = contentValue("lorem", "ru", 0, "paragraph");
  const short = contentValue("lorem", "ru", 0, "short");
  assert.ok(paragraph.length > sentence.length);
  assert.ok(short.length < sentence.length);
  assert.notEqual(paragraph, contentValue("lorem", "ru", 1, "paragraph"));
  const uniq = new Set(Array.from({ length: 8 }, (_, i) => contentValue("lorem", "en", i)));
  assert.equal(uniq.size, 8);
});

test("имена, телефоны, адреса, даты и суммы стабильны и различны", () => {
  const kinds: ContentKind[] = ["name", "phone", "address", "date", "amount"];
  for (const kind of kinds) {
    for (const lang of ["ru", "en"] as ContentLang[]) {
      const values = Array.from({ length: 12 }, (_, i) => contentValue(kind, lang, i));
      assert.equal(new Set(values).size, 12, `${kind}/${lang}`);
      assert.equal(contentValue(kind, lang, 0), values[0]);
    }
  }

  assert.equal(contentValue("name", "ru", 0), "Анна Соколова");
  assert.equal(contentValue("name", "ru", 1), "Борис Орлов");
  assert.equal(contentValue("name", "en", 0), "Anna Harris");
  assert.match(contentValue("phone", "ru", 0), /^\+7 900 \d{3}-\d{2}-\d{2}$/);
  assert.equal(contentValue("phone", "en", 0), "+1 202 555-0100");
  assert.equal(contentValue("phone", "en", 100), "+1 202 555-0100");
  assert.match(contentValue("address", "ru", 0), /^г\. Омск, ул\. Ленина, д\. 1$/);
  assert.equal(contentValue("address", "en", 0), "1 Main Street, Omsk");
  assert.equal(contentValue("date", "ru", 0), "02.03.2026");
  assert.equal(contentValue("date", "ru", 1), "03.03.2026");
  assert.equal(contentValue("date", "ru", 30), "01.04.2026");
  assert.equal(contentValue("date", "en", 0), "Mar 2, 2026");
  assert.equal(contentValue("amount", "ru", 0), "1 250,00 ₽");
  assert.equal(contentValue("amount", "en", 0), "$1,250.00");
  assert.notEqual(contentValue("amount", "ru", 0), contentValue("amount", "ru", 1));
});

test("сбор слоёв: фрейм, вложенная группа, стикер, блокировка и страница", () => {
  const ix = sampleTree();
  assert.deepEqual(collectTextTargets(ix, ["f"]), { ids: ["t1", "t2"], skippedLocked: 1 });
  assert.deepEqual(collectTextTargets(ix, ["t3", "f"]).ids, ["t3", "t1", "t2"]);
  assert.deepEqual(collectTextTargets(ix, ["t2"]).ids, ["t2"]);
  assert.deepEqual(collectTextTargets(ix, ["page"]), { ids: [], skippedLocked: 0 });
  assert.deepEqual(collectTextTargets(ix, ["t1", "t1"]).ids, ["t1"]);
  assert.deepEqual(collectTextTargets(ix, ["missing", "r"]).ids, []);

  const open = sampleTree();
  open.byId.s.locked = false;
  assert.deepEqual(collectTextTargets(open, ["g"]).ids, ["t2", "s"]);
});

test("патчи разные, а запись в документ — один шаг undo", () => {
  const patches = contentPatches(["a", "b", "c"], "name", "ru");
  assert.equal(patches.a.text, "Анна Соколова");
  assert.notEqual(patches.a.text, patches.b.text);
  assert.notEqual(patches.b.text, patches.c.text);

  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const a = defaultNode("text", { parentId: pageId, text: "было а" });
  const b = defaultNode("text", { parentId: pageId, text: "было б" });
  commitLocal(doc, () => {
    const idx = indicesBetween(lastChildIndex(freshIndex(doc), pageId), null, 2);
    a.index = idx[0];
    b.index = idx[1];
    insertNodes(doc, [a, b], LOCAL_ORIGIN);
  });
  um.stopCapturing();
  const ids = collectTextTargets(freshIndex(doc), [a.id, b.id]).ids;
  const next = contentPatches(ids, "phone", "ru");
  commitUpdate(doc, next, () => um.stopCapturing());
  assert.equal(um.undoStack.length, 2);
  assert.equal(docToSnapshot(doc).nodes[a.id].text, next[a.id].text);
  assert.notEqual(docToSnapshot(doc).nodes[a.id].text, docToSnapshot(doc).nodes[b.id].text);
  um.undo();
  assert.equal(docToSnapshot(doc).nodes[a.id].text, "было а");
  assert.equal(docToSnapshot(doc).nodes[b.id].text, "было б");
  um.redo();
  assert.equal(docToSnapshot(doc).nodes[a.id].text, next[a.id].text);
});
