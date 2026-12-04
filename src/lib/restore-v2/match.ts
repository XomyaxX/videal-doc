// Возврат архива «Связанных файлов» v2: чистые функции разбора имён и сопоставления (без fs) — для превью, применения и тестов.

/** denied — «нет права записи»: цель есть, но этому сотруднику/серверу туда писать нельзя (не применяется никогда). */
export type RestoreAction = "unchanged" | "replace" | "add" | "conflict" | "rejected" | "denied";
export type RestoreMatch = "path" | "name" | "new" | "manual" | "none";

/** Запись zip после распаковки (sha256 считает распаковщик). rel — путь относительно папки с vd-links.json; "" — отклонено. */
export type ArchiveEntry = {
  id: string;
  name: string;
  rel: string;
  size: number;
  sha256: string;
  rejected?: string;
};

export type ManifestHashes = Record<string, { server: string; archive: string; size?: number }>;

export type ManifestInfo = {
  root: string;
  files: string[];
  hashes: ManifestHashes;
};

export type RestoreRow = {
  id: string;
  archRel: string;
  name: string;
  size: number;
  sha256: string;
  action: RestoreAction;
  match: RestoreMatch;
  /** Куда ляжет (путь в Data). Для конфликта — пусто, пока человек не выберет. */
  target: string;
  candidates?: string[];
  oldSha256?: string;
  note?: string;
  /** Галочка по умолчанию. */
  checked: boolean;
  global?: boolean;
};

export type PlanInput = {
  entries: ArchiveEntry[];
  manifest: ManifestInfo | null;
  rootRel: string;
  /** Что лежит по пути в Data: файл, папка или ничего. */
  kindOf: (rel: string) => "file" | "dir" | null;
  /** Имя файла (нижний регистр) → пути в Data (без скрытых папок и папок резервных копий). */
  nameIndex: Map<string, string[]>;
  /** sha256 файлов на сервере (для целей по пути и по имени). */
  serverSha: Map<string, string>;
};

const BLOCKED_EXT = new Set([".exe", ".bat", ".cmd", ".com", ".msi", ".dll", ".sh", ".ps1", ".js", ".vbs", ".scr"]);
const BAD_CHARS = /[<>:"|?*\u0000-\u001f]/;
export const BACKUP_DIRS = new Set(["back", "backup", "backups"]);
export const MAX_NAME_LEN = 400;
export const MAX_DEPTH = 32;

export function extOfName(name: string) {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i).toLowerCase() : "";
}

export function baseName(rel: string) {
  const s = rel.replace(/\\/g, "/");
  return s.slice(s.lastIndexOf("/") + 1);
}

export function dirName(rel: string) {
  const s = rel.replace(/\\/g, "/");
  const i = s.lastIndexOf("/");
  return i >= 0 ? s.slice(0, i) : "";
}

export function joinPath(dir: string, name: string) {
  return dir ? `${dir}/${name}` : name;
}

export function isGlobalRel(rel: string) {
  const top = rel.split("/")[0]?.toLowerCase();
  return top === "global";
}

export function isServiceName(rel: string) {
  return baseName(rel).toLowerCase() === "vd-links.json";
}

/** Мусор архиваторов и резервные копии Blender (.blend1, .blend2…) — молча пропускаем (не строка превью). */
export function isJunkEntry(name: string) {
  const s = name.replace(/\\/g, "/");
  return s.startsWith("__MACOSX/") || /\.blend\d+$/i.test(s) || /(^|\/)\.DS_Store$/i.test(s) || /(^|\/)Thumbs\.db$/i.test(s) || /(^|\/)desktop\.ini$/i.test(s);
}

/**
 * Проверка имени записи zip. Возвращает нормализованный путь или причину отказа.
 * Ничего не «исправляет»: traversal/абсолютные/симлинки — отклоняются, а не переписываются.
 */
export function checkArchiveName(raw: string, opts?: { symlink?: boolean }): { rel: string } | { rejected: string } {
  const name = String(raw || "");
  if (opts?.symlink) return { rejected: "симлинк — не принимаем" };
  if (!name || name.length > MAX_NAME_LEN) return { rejected: "пустое или слишком длинное имя" };
  const s = name.replace(/\\/g, "/");
  if (s.startsWith("/") || /^[A-Za-z]:/.test(s)) return { rejected: "абсолютный путь — вне Data" };
  const parts = s.split("/").filter((p) => p !== "" && p !== ".");
  if (!parts.length) return { rejected: "пустое имя" };
  if (parts.some((p) => p === "..")) return { rejected: "выход за папку (..) — вне Data" };
  if (parts.length > MAX_DEPTH) return { rejected: "слишком глубокая вложенность" };
  if (parts.some((p) => p.startsWith("."))) return { rejected: "скрытая/служебная папка" };
  if (parts.some((p) => BAD_CHARS.test(p) || p !== p.trim())) return { rejected: "недопустимые символы в имени" };
  if (parts[0].toLowerCase() === "data" && parts.length > 1) parts.shift();
  const rel = parts.join("/");
  if (BLOCKED_EXT.has(extOfName(parts[parts.length - 1]))) return { rejected: "этот тип файла нельзя загрузить" };
  return { rel };
}

/** Убрать префикс папки, в которой лежит vd-links.json (архив могли упаковать ещё в одну папку). */
export function stripPackRoot(rel: string, packRoot: string): string | null {
  if (!packRoot) return rel;
  const p = `${packRoot}/`;
  if (rel.toLowerCase().startsWith(p.toLowerCase())) return rel.slice(p.length);
  return null;
}

/** Какие файлы сервера нужно захешировать для превью (цели по пути и единственные совпадения по имени). */
export function hashCandidates(input: Omit<PlanInput, "serverSha">): string[] {
  const out = new Set<string>();
  const manifestFiles = new Set((input.manifest?.files || []).map((f) => f.toLowerCase()));
  for (const e of input.entries) {
    if (e.rejected || !e.rel || isServiceName(e.rel)) continue;
    if (input.kindOf(e.rel) === "file") {
      out.add(e.rel);
      continue;
    }
    if (manifestFiles.has(e.rel.toLowerCase())) continue;
    const hits = input.nameIndex.get(baseName(e.rel).toLowerCase()) || [];
    if (hits.length === 1) out.add(hits[0]);
  }
  return [...out];
}

/** Превью: действие по каждому файлу архива. Ничего не пишет. */
export function planRestore(input: PlanInput): RestoreRow[] {
  const rows: RestoreRow[] = [];
  const manifestFiles = new Set((input.manifest?.files || []).map((f) => f.toLowerCase()));
  const hashes = input.manifest?.hashes || {};
  const defaultDir = dirName(input.rootRel);
  for (const e of input.entries) {
    const base: Omit<RestoreRow, "action" | "match" | "target" | "checked"> = {
      id: e.id,
      archRel: e.rel || e.name,
      name: baseName(e.rel || e.name),
      size: e.size,
      sha256: e.sha256,
    };
    if (e.rejected || !e.rel) {
      rows.push({ ...base, action: "rejected", match: "none", target: "", checked: false, note: e.rejected || "вне Data" });
      continue;
    }
    if (isServiceName(e.rel)) continue;
    const global = isGlobalRel(e.rel);
    const kind = input.kindOf(e.rel);
    if (kind === "dir") {
      rows.push({ ...base, action: "rejected", match: "none", target: "", checked: false, note: "на сервере по этому пути папка" });
      continue;
    }
    let target = "";
    let match: RestoreMatch = "path";
    if (kind === "file") {
      target = e.rel;
    } else if (manifestFiles.has(e.rel.toLowerCase())) {
      // Файл из манифеста, а на сервере его уже нет — возвращаем на прежнее место, по имени не ищем.
      rows.push({ ...base, action: "add", match: "path", target: e.rel, checked: !global, global, note: "был в архиве, на сервере сейчас нет" });
      continue;
    } else {
      const hits = input.nameIndex.get(baseName(e.rel).toLowerCase()) || [];
      if (hits.length > 1) {
        rows.push({
          ...base,
          action: "conflict",
          match: "name",
          target: "",
          candidates: [...hits].sort(),
          checked: false,
          global,
          note: `имя совпадает с ${hits.length} файлами — выберите, что заменить`,
        });
        continue;
      }
      if (hits.length === 1) {
        target = hits[0];
        match = "name";
      } else {
        const dir = dirName(e.rel);
        const addTo = dir ? e.rel : joinPath(defaultDir, e.rel);
        const addGlobal = isGlobalRel(addTo);
        rows.push({
          ...base,
          action: "add",
          match: "new",
          target: addTo,
          checked: !addGlobal,
          global: addGlobal,
          note: dir ? "новый файл" : "новый файл в корне архива — кладём в папку главного файла",
        });
        continue;
      }
    }
    const tGlobal = isGlobalRel(target);
    const server = input.serverSha.get(target) || "";
    const m = match === "path" ? hashes[e.rel] || hashes[target] : undefined;
    const row: RestoreRow = { ...base, action: "replace", match, target, oldSha256: server, checked: !tGlobal, global: tGlobal };
    if (server && e.sha256 === server) {
      row.action = "unchanged";
      row.checked = false;
    } else if (m && e.sha256 === m.archive) {
      row.action = "unchanged";
      row.checked = false;
      row.note = server && server !== m.server ? "в архиве без правок, на сервере файл новее — не трогаем" : "без правок (пути .blend относительные)";
    } else if (m && server && m.server && server !== m.server) {
      row.action = "conflict";
      row.checked = false;
      row.candidates = [target];
      row.target = "";
      row.note = "файл изменён и в архиве, и на сервере после скачивания — решите вручную";
    } else if (match === "name") {
      row.note = `по имени → ${target}`;
    }
    if (tGlobal && row.action === "replace") row.note = `${row.note ? `${row.note}; ` : ""}Global — по умолчанию не трогаем`;
    rows.push(row);
  }
  // Две записи архива на одну цель — конфликт обеим.
  const byTarget = new Map<string, RestoreRow[]>();
  for (const r of rows) {
    if (!r.target || (r.action !== "replace" && r.action !== "add")) continue;
    const k = r.target.toLowerCase();
    byTarget.set(k, [...(byTarget.get(k) || []), r]);
  }
  for (const list of byTarget.values()) {
    if (list.length < 2) continue;
    for (const r of list) {
      r.candidates = [r.target];
      r.action = "conflict";
      r.checked = false;
      r.note = `${list.length} файла архива указывают на одну цель — выберите вручную`;
      r.target = "";
    }
  }
  rows.sort(byAction);
  return rows;
}

const ACTION_ORDER: Record<RestoreAction, number> = { conflict: 0, replace: 1, add: 2, denied: 3, rejected: 4, unchanged: 5 };
function byAction(a: RestoreRow, b: RestoreRow) {
  return ACTION_ORDER[a.action] - ACTION_ORDER[b.action] || a.archRel.localeCompare(b.archRel);
}

/** Выбор человека в превью. */
export type RestorePick = { id: string; apply: boolean; target?: string; addDir?: string };

export type FinalStep = {
  id: string;
  archRel: string;
  target: string;
  kind: "replace" | "add";
  match: RestoreMatch;
  oldSha256: string;
  sha256: string;
  size: number;
};

/**
 * Превью + выбор → список шагов. Конфликт без выбора цели не применяется никогда; цель конфликта — только из кандидатов
 * (или «добавить как новый» в папку); отклонённые и «без изменений» не применяются.
 */
export function resolvePicks(
  rows: RestoreRow[],
  picks: RestorePick[],
  kindOf: (rel: string) => "file" | "dir" | null,
  normalize: (rel: string) => string,
): { steps: FinalStep[]; errors: string[] } {
  const errors: string[] = [];
  const steps: FinalStep[] = [];
  const pickMap = new Map(picks.map((p) => [p.id, p]));
  for (const r of rows) {
    const p = pickMap.get(r.id);
    const apply = p ? p.apply : r.checked;
    if (!apply) continue;
    if (r.action === "rejected") {
      errors.push(`${r.archRel}: отклонён (${r.note || "вне Data"})`);
      continue;
    }
    if (r.action === "denied") {
      errors.push(`${r.archRel}: ${r.note || "нет права записи"}`);
      continue;
    }
    if (r.action === "unchanged") continue;
    let target = r.target;
    let kind: "replace" | "add" = r.action === "add" ? "add" : "replace";
    let match = r.match;
    if (p?.addDir !== undefined && (r.action === "add" || r.action === "conflict")) {
      try {
        target = normalize(joinPath(normalize(p.addDir), r.name));
      } catch {
        errors.push(`${r.archRel}: некорректная папка`);
        continue;
      }
      kind = "add";
      match = "manual";
      const k = kindOf(target);
      if (k) {
        errors.push(`${r.archRel}: в «${p.addDir || "Data"}» уже есть ${r.name} — выберите замену или другую папку`);
        continue;
      }
    } else if (r.action === "conflict") {
      if (!p?.target || !(r.candidates || []).includes(p.target)) {
        errors.push(`${r.archRel}: конфликт — выберите цель из списка`);
        continue;
      }
      target = p.target;
      kind = kindOf(target) === "file" ? "replace" : "add";
      match = "manual";
    }
    if (!target) {
      errors.push(`${r.archRel}: нет цели`);
      continue;
    }
    steps.push({
      id: r.id,
      archRel: r.archRel,
      target,
      kind,
      match,
      oldSha256: kind === "replace" ? r.oldSha256 || "" : "",
      sha256: r.sha256,
      size: r.size,
    });
  }
  const seen = new Map<string, string>();
  for (const s of steps) {
    const k = s.target.toLowerCase();
    if (seen.has(k)) errors.push(`${s.archRel} и ${seen.get(k)} ведут в один файл ${s.target}`);
    else seen.set(k, s.archRel);
  }
  return { steps, errors };
}

/** Новые missing: были ли они до возврата. */
export function newMissing(before: string[], after: string[]) {
  const was = new Set(before.map((s) => s.toLowerCase()));
  return after.filter((s) => !was.has(s.toLowerCase()));
}

/**
 * Пометить строки превью без права записи (writeDenied → причина). replace/add с закрытой целью → denied (галочка снята);
 * у конфликта убираются кандидаты, куда писать нельзя; если не осталось ни одного — denied.
 */
export function markDenied(rows: RestoreRow[], denied: (rel: string) => string | null): RestoreRow[] {
  return rows.map((r): RestoreRow => {
    if (r.action === "replace" || r.action === "add") {
      const why = r.target ? denied(r.target) : null;
      return why ? { ...r, action: "denied" as const, checked: false, note: why } : r;
    }
    if (r.action === "conflict" && r.candidates?.length) {
      const ok = r.candidates.filter((c) => !denied(c));
      if (ok.length === r.candidates.length) return r;
      if (!ok.length) return { ...r, action: "denied" as const, checked: false, candidates: [], note: denied(r.candidates[0]) || "нет права записи" };
      return { ...r, candidates: ok, note: [r.note, `без права записи скрыто вариантов: ${r.candidates.length - ok.length}`].filter(Boolean).join("; ") };
    }
    return r;
  }).sort(byAction);
}
