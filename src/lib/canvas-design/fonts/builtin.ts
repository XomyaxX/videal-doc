import type { FontCategory, FontStyleName } from "./types";

export type BuiltinFile = { subset: string; file: string; bytes: number; unicodeRange: string };
export type BuiltinFace = { weight: number; style: FontStyleName; files: BuiltinFile[]; woff: BuiltinFile[] };
export type BuiltinFamily = {
  family: string;
  slug: string;
  category: FontCategory;
  license: string;
  yo: boolean;
  faces: BuiltinFace[];
};

type Catalog = {
  format: string;
  familyCount: number;
  woff2Bytes: number;
  woffBytes: number;
  families: BuiltinFamily[];
};

let data: Catalog | null = null;
let pending: Promise<Catalog> | null = null;
let version = 0;
const listeners = new Set<() => void>();

/** Каталог — отдельный чанк: import() при открытии списка и перед загрузкой начертания, не в первом чанке холста. */
export function loadBuiltinCatalog(): Promise<Catalog> {
  if (data) return Promise.resolve(data);
  if (!pending) {
    pending = import("./builtin-catalog.json").then((mod) => {
      const raw = (mod as { default?: Catalog }).default ?? (mod as unknown as Catalog);
      data = raw;
      version += 1;
      for (const cb of listeners) cb();
      return data;
    });
  }
  return pending;
}

export function builtinCatalogLoaded() {
  return data != null;
}

export function subscribeBuiltinCatalog(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function builtinCatalogVersion() {
  return version;
}

export function builtinCatalog() {
  return data;
}

export function builtinFamilies(): BuiltinFamily[] {
  return data?.families ?? [];
}

export function builtinStats() {
  if (!data) return { familyCount: 0, woff2Bytes: 0, woffBytes: 0 };
  return { familyCount: data.familyCount, woff2Bytes: data.woff2Bytes, woffBytes: data.woffBytes };
}

/** Только файлы из каталога. Чужой slug или имя с `..` — null. */
export function findBuiltinFile(slug: string, file: string): { slug: string; file: string } | null {
  if (!data) return null;
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  if (!/^[a-z0-9-]+\.woff2?$/.test(file)) return null;
  const fam = data.families.find((f) => f.slug === slug);
  if (!fam) return null;
  for (const face of fam.faces) {
    if (face.files.some((x) => x.file === file) || face.woff.some((x) => x.file === file)) return { slug, file };
  }
  return null;
}
