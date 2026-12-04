// Копирует шрифты Excalidraw из node_modules в public/excalidraw-assets (офисный контур без CDN).
// Запуск после обновления @excalidraw/excalidraw: node scripts/copy-excalidraw-assets.mjs
// Имена файлов совпадают с тем, что запрашивает пакет (./fonts/<Семейство>/<файл>.woff2 от EXCALIDRAW_ASSET_PATH);
// VERSION — версия пакета, из которой скопировано (проверяет src/lib/excalidraw-assets.test.ts).
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const pkg = "node_modules/@excalidraw/excalidraw";
const src = `${pkg}/dist/prod/fonts`;
const dst = "public/excalidraw-assets/fonts";
rmSync(dst, { recursive: true, force: true });
cpSync(src, dst, { recursive: true });
const ver = JSON.parse(readFileSync(`${pkg}/package.json`, "utf8")).version;
writeFileSync("public/excalidraw-assets/VERSION", ver + "\n");
console.log("ok", dst, ver);
