// Офис без внешней сети: каждый шрифт, который запрашивает установленный @excalidraw/excalidraw,
// должен лежать в public/excalidraw-assets под тем же относительным путём (иначе — fallback на esm.sh).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const pkgDir = path.join(process.cwd(), "node_modules/@excalidraw/excalidraw");
const distDir = path.join(pkgDir, "dist/prod");
const publicDir = path.join(process.cwd(), "public/excalidraw-assets");

function referencedFonts(): string[] {
  const out = new Set<string>();
  for (const f of readdirSync(distDir)) {
    if (!f.endsWith(".js")) continue;
    const src = readFileSync(path.join(distDir, f), "utf8");
    for (const m of src.matchAll(/["'`]\.\/(fonts\/[A-Za-z0-9_\-/.]+\.woff2)["'`]/g)) out.add(m[1]);
  }
  return [...out].sort();
}

test("excalidraw: все шрифты, на которые ссылается пакет, есть в public/excalidraw-assets", () => {
  const fonts = referencedFonts();
  assert.ok(fonts.length > 50, `ожидали много подмножеств шрифтов, нашли ${fonts.length}`);
  const missing = fonts.filter((f) => !existsSync(path.join(publicDir, f)));
  assert.deepEqual(missing, [], `нет локально: ${missing.slice(0, 5).join(", ")}`);
});

test("excalidraw: версия пакета совпадает с той, из которой скопированы шрифты", () => {
  const ver = JSON.parse(readFileSync(path.join(pkgDir, "package.json"), "utf8")).version as string;
  const stamp = readFileSync(path.join(publicDir, "VERSION"), "utf8").trim();
  assert.equal(stamp, ver);
});

test("excalidraw: путь ассетов выставляется до импорта пакета", () => {
  const dir = path.join(process.cwd(), "src/app/(office)/canvas/[id]");
  for (const f of ["ExcalidrawHost.tsx", "LayersPanel.tsx"]) {
    const src = readFileSync(path.join(dir, f), "utf8");
    const a = src.indexOf('import "./excalidraw-asset-path"');
    const b = src.search(/from "@excalidraw\/excalidraw"|import "@excalidraw\/excalidraw/);
    assert.ok(a >= 0 && a < b, `${f}: excalidraw-asset-path должен импортироваться раньше @excalidraw/excalidraw`);
  }
});

test("excalidraw: из src FontFace убираются CDN, локальный url остаётся", async () => {
  const { stripCdnFontSources, isCdnUrl } = await import("../app/(office)/canvas/[id]/excalidraw-asset-path");
  const local = "url(http://127.0.0.1:3310/excalidraw-assets/fonts/Nunito/N.woff2) format('woff2')";
  const cdn = "url(https://esm.sh/@excalidraw/excalidraw@0.18.1/dist/prod/fonts/Nunito/N.woff2) format('woff2')";
  assert.equal(stripCdnFontSources(`${local}, ${cdn}`), local);
  assert.equal(stripCdnFontSources(cdn), cdn); // только CDN — не трогаем, чтобы не сломать FontFace
  assert.equal(stripCdnFontSources(local), local);
  assert.ok(isCdnUrl("https://esm.sh/@excalidraw/excalidraw@0.18.1/dist/prod/fonts/x.woff2"));
  assert.ok(isCdnUrl("https://unpkg.com/x") && isCdnUrl("https://cdn.jsdelivr.net/x"));
  assert.ok(!isCdnUrl("http://127.0.0.1:3310/excalidraw-assets/fonts/x.woff2"));
});
