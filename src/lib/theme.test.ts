import { test } from "node:test";
import assert from "node:assert/strict";
import { applyThemeMode, rootElement, rootHasClass, toggleRootClass } from "./theme";

const g = globalThis as { document?: unknown };

test("P2-05: без document и без <html> тема не падает на .classList", () => {
  const saved = g.document;
  try {
    delete g.document;
    assert.equal(rootElement(), null);
    assert.equal(rootHasClass("dark"), false);
    assert.doesNotThrow(() => toggleRootClass("dark", true));
    assert.doesNotThrow(() => applyThemeMode("dark"));
    g.document = { documentElement: null };
    assert.equal(rootElement(), null);
    assert.doesNotThrow(() => applyThemeMode("light"));
    assert.doesNotThrow(() => toggleRootClass("motion-reduce", true));
  } finally {
    if (saved === undefined) delete g.document;
    else g.document = saved;
  }
});

test("P2-05: с <html> класс ставится и читается как раньше", () => {
  const saved = g.document;
  const cls = new Set<string>();
  const el = { classList: { toggle: (c: string, on: boolean) => (on ? cls.add(c) : cls.delete(c), on), contains: (c: string) => cls.has(c) }, style: {} as { colorScheme?: string } };
  try {
    g.document = { documentElement: el };
    applyThemeMode("dark");
    assert.equal(rootHasClass("dark"), true);
    assert.equal(el.style.colorScheme, "dark");
    toggleRootClass("dark", false);
    assert.equal(rootHasClass("dark"), false);
  } finally {
    if (saved === undefined) delete g.document;
    else g.document = saved;
  }
});
