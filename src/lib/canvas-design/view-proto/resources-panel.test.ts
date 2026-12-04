import assert from "node:assert/strict";
import { test } from "node:test";
import {
  listResources,
  registerResource,
  resourcesChord,
  resourcesPanelSnapshot,
  searchResources,
  setResourcesPanel,
  toggleResourcesPanel,
  type ChordEvent,
  type ResourceEntry,
} from "./resources-panel";

const base: ChordEvent = { code: "KeyI", shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };

function entry(over: Partial<ResourceEntry> = {}): ResourceEntry {
  return { id: "btn", label: "Кнопка", tab: "components", keywords: "ui", ...over };
}

test("поиск ресурсов остаётся на вкладке и не смотрит на регистр", () => {
  const items = [
    entry({ id: "b", label: "Вторая", tab: "plugins" }),
    entry({ id: "a", label: "Альфа", tab: "components", keywords: "kit" }),
    entry(),
    entry({ id: "logo", label: "Логотип", tab: "assets" }),
  ];
  assert.deepEqual(searchResources(items, "components", "").map((item) => item.id), ["a", "btn"]);
  assert.deepEqual(searchResources(items, "components", "KIT").map((item) => item.id), ["a"]);
  assert.deepEqual(searchResources(items, "plugins", "кноп"), []);
  assert.deepEqual(searchResources(items, "assets", "лог").map((item) => item.id), ["logo"]);
});

test("аккорд ресурсов — только Shift+I", () => {
  assert.equal(resourcesChord({ ...base, shiftKey: true }), true);
  assert.equal(resourcesChord(base), false);
  assert.equal(resourcesChord({ ...base, shiftKey: true, ctrlKey: true }), false);
  assert.equal(resourcesChord({ ...base, shiftKey: true, metaKey: true }), false);
  assert.equal(resourcesChord({ ...base, shiftKey: true, altKey: true }), false);
  assert.equal(resourcesChord({ ...base, code: "KeyK", shiftKey: true }), false);
});

test("регистрация ресурса заменяет id, чужая вкладка отбрасывается, окно помнит сессию", () => {
  assert.equal(resourcesPanelSnapshot().open, false);
  const first = registerResource(entry({ id: "card", label: "Карточка", tab: "components" }));
  const second = registerResource(entry({ id: "card", label: "Карточка 2", tab: "components" }));
  try {
    assert.equal(listResources().filter((item) => item.id === "card").length, 1);
    assert.equal(listResources().find((item) => item.id === "card")?.label, "Карточка 2");
    first();
    assert.equal(listResources().some((item) => item.id === "card"), true);
    registerResource(entry({ id: "bad", label: "Нет", tab: "widgets" as ResourceEntry["tab"] }));
    assert.equal(listResources().some((item) => item.id === "bad"), false);
    toggleResourcesPanel();
    const session = resourcesPanelSnapshot().session;
    assert.equal(resourcesPanelSnapshot().open, true);
    setResourcesPanel(true);
    assert.equal(resourcesPanelSnapshot().session, session);
    toggleResourcesPanel();
    assert.equal(resourcesPanelSnapshot().open, false);
    toggleResourcesPanel();
    assert.equal(resourcesPanelSnapshot().session, session + 1);
  } finally {
    first();
    second();
    setResourcesPanel(false);
    assert.equal(listResources().some((item) => item.id === "card"), false);
    assert.equal(resourcesPanelSnapshot().open, false);
  }
});
