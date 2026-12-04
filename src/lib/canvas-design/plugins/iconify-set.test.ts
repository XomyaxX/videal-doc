import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { IconSetFile } from "./icon-catalog";
import { iconBodyToModel } from "./icons";
import { iconifyToCatalog } from "./iconify-set";

function bodyOf(cat: IconSetFile, name: string): string {
  if (cat.icons[name]) return cat.icons[name];
  const parent = cat.aliases?.[name];
  return parent ? cat.icons[parent] ?? "" : "";
}

test("псевдоним доходит до тела, скрытое имя не попадает", () => {
  const cat = iconifyToCatalog({
    prefix: "x",
    icons: {
      a: { body: '<path fill="currentColor" d="M0 0h1v1H0z"/>' },
      secret: { body: '<path d="M9 9"/>', hidden: true },
    },
    aliases: {
      b: { parent: "a" },
      c: { parent: "b" },
      d: { parent: "a", hidden: true },
      e: { parent: "secret" },
    },
  });
  assert.equal(cat.prefix, "x");
  assert.equal(cat.width, 24);
  assert.equal(cat.aliases?.b, "a");
  assert.equal(cat.aliases?.c, "a");
  assert.equal(cat.aliases?.d, undefined);
  assert.equal(cat.aliases?.e, undefined);
  assert.equal(cat.icons.secret, undefined);
  assert.equal(bodyOf(cat, "c").includes("M0 0"), true);
});

test("четыре офлайн-набора открываются и дают контур", async () => {
  const packs: [string, string, string | null, "fill" | "stroke", number][] = [
    ["lucide", "house", "home", "stroke", 24],
    ["mdi", "home", null, "fill", 24],
    ["tabler", "home", null, "stroke", 24],
    ["ph", "house", null, "fill", 256],
  ];
  for (const [id, name, alias, mode, size] of packs) {
    const mod = (await import(`@iconify-json/${id}/icons.json`)) as { default?: unknown };
    const raw = mod.default ?? mod;
    const cat = iconifyToCatalog(raw as Parameters<typeof iconifyToCatalog>[0]);
    assert.equal(cat.prefix, id);
    assert.equal(cat.width, size);
    assert.equal(cat.height, size);
    assert.ok(cat.icons[name], id);
    if (alias) assert.equal(cat.aliases?.[alias], name);
    const model = iconBodyToModel(bodyOf(cat, alias || name));
    assert.equal(model.mode, mode, id);
    assert.match(model.d, /^[Mm]/, id);
  }
});

test("загрузчик тянет наборы динамическим import, не из первого снимка lucide.json", () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../app/(office)/canvas/[id]/design/plugins/icons/load.ts"), "utf8");
  for (const id of ["lucide", "mdi", "tabler", "ph"]) {
    assert.match(src, new RegExp(`import\\("@iconify-json/${id}/icons\\.json"\\)`));
  }
  assert.equal(src.includes("data/lucide.json"), false);
});
