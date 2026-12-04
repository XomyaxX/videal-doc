import "server-only";
import { createRequire } from "node:module";
import path from "path";

/** Абсолютный путь к файлу @fontsource. slug и file уже проверены каталогом. */
export function fontsourceAbs(slug: string, file: string): string {
  const root = path.resolve(/* turbopackIgnore: true */ process.cwd(), "node_modules", "@fontsource", slug, "files");
  const abs = path.resolve(/* turbopackIgnore: true */ root, file);
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  if (!abs.startsWith(prefix)) throw new Error("Некорректный путь");
  return abs;
}

export function canvasFontsRoot(): string {
  const req = createRequire(path.join(process.cwd(), "package.json"));
  return path.dirname(req.resolve("@videal-doc/canvas-fonts/package.json"));
}
