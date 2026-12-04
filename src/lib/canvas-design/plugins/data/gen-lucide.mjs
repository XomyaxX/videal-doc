/** Пересобрать lucide.json из node_modules/lucide-react. Сеть не нужна. Запуск из корня клона: node src/lib/canvas-design/plugins/data/gen-lucide.mjs */
import { readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath, pathToFileURL } from "url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../../../..");
const iconsDir = join(root, "node_modules/lucide-react/dist/esm/icons");
const mapFile = join(root, "node_modules/lucide-react/dist/esm/dynamicIconImports.js");
const outFile = join(here, "lucide.json");

function iconNodeToBody(nodes) {
  return nodes
    .map(([tag, attrs]) => {
      const a = { fill: "none", stroke: "currentColor", "stroke-width": "2", ...attrs };
      delete a.key;
      const parts = Object.entries(a)
        .filter(([, v]) => v != null && v !== "")
        .map(([k, v]) => `${k}="${String(v).replace(/"/g, "&quot;")}"`)
        .join(" ");
      return `<${tag} ${parts}/>`;
    })
    .join("");
}

const text = readFileSync(mapFile, "utf8");
const re = /"([^"]+)": \(\) => import\('\.\/icons\/([^']+)\.js'\)/g;
const pairs = [];
for (const m of text.matchAll(re)) pairs.push([m[1], m[2]]);

const bodyByFile = new Map();
const icons = {};
const aliases = {};
for (const [name, file] of pairs) {
  let body = bodyByFile.get(file);
  if (!body) {
    const mod = await import(pathToFileURL(join(iconsDir, `${file}.js`)).href);
    if (!mod.__iconNode) continue;
    body = iconNodeToBody(mod.__iconNode);
    bodyByFile.set(file, body);
  }
  if (name === file) icons[name] = body;
  else aliases[name] = file;
}

writeFileSync(outFile, JSON.stringify({ prefix: "lucide", width: 24, height: 24, icons, aliases }));
console.log(`icons=${Object.keys(icons).length} aliases=${Object.keys(aliases).length} bytes=${readFileSync(outFile).length}`);
