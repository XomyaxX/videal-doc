/**
 * Что выгружать в PDF дизайн-файла (QA T-KA1B P1-1): клиент шлёт ту же цель, что для SVG/PNG
 * ({ rootId } — страница/фрейм, { nodeIds } — выделение), сервер переводит её в опции пакета:
 *  - frameIds — страницы PDF (по одной на id), их же пакет использует для подгрузки картинок;
 *  - nodeIds — если задан, каждая страница рисует именно эти узлы (выделение одним листом).
 * Без цели — как раньше (все фреймы верхнего уровня).
 */
export type PdfTargetBody = { rootId?: unknown; nodeIds?: unknown; frameIds?: unknown };
export type PdfTarget = { frameIds?: string[]; nodeIds?: string[] };
type RawNode = { type?: unknown; parentId?: unknown; visible?: unknown; index?: unknown };

const PAGE_TYPES = new Set(["frame", "component", "section"]);
const MAX = 200;

const ids = (v: unknown) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 100))].slice(0, MAX) : [];

function pageOf(nodes: Record<string, RawNode>, id: string): string | null {
  let cur: string | null = id;
  for (let i = 0; cur && i < 64; i++) {
    const n: RawNode | undefined = nodes[cur];
    if (!n) return null;
    if (n.type === "page") return cur;
    cur = typeof n.parentId === "string" ? n.parentId : null;
  }
  return null;
}

/** Видимые фреймы-страницы прямо на странице pageId, в порядке слоёв. */
export function pageFrames(nodes: Record<string, RawNode>, pageId: string): string[] {
  return Object.entries(nodes)
    .filter(([, n]) => n && n.parentId === pageId && PAGE_TYPES.has(String(n.type)) && n.visible !== false)
    .sort(([, a], [, b]) => (String(a.index ?? "") < String(b.index ?? "") ? -1 : String(a.index ?? "") > String(b.index ?? "") ? 1 : 0))
    .map(([id]) => id);
}

export function resolvePdfTarget(nodes: Record<string, RawNode>, body: PdfTargetBody | null | undefined): PdfTarget {
  const b = body && typeof body === "object" ? body : {};
  const sel = ids(b.nodeIds).filter((id) => nodes[id]);
  if (sel.length) {
    const allFrames = sel.every((id) => {
      const n = nodes[id];
      return PAGE_TYPES.has(String(n.type)) && typeof n.parentId === "string" && nodes[n.parentId]?.type === "page";
    });
    if (allFrames) return { frameIds: sel };
    // смешанное выделение — один лист: страница выделения (для картинок) + сами узлы
    const page = pageOf(nodes, sel[0]);
    return { frameIds: [page ?? sel[0]], nodeIds: sel };
  }
  const root = typeof b.rootId === "string" ? b.rootId : "";
  if (root && nodes[root]) {
    if (nodes[root].type !== "page") return { frameIds: [root] };
    const frames = pageFrames(nodes, root);
    return { frameIds: frames.length ? frames : [root] };
  }
  const legacy = ids(b.frameIds);
  return legacy.length ? { frameIds: legacy } : {};
}

/**
 * QA C-9: разбор тела POST /export/pdf. Пусто → {} (первая страница, как раньше);
 * битый JSON, не объект, rootId не строка, nodeIds/frameIds не массив строк → ошибка (400).
 */
export function parsePdfBody(text: string): { ok: true; body: PdfTargetBody } | { ok: false; error: string } {
  if (!text.trim()) return { ok: true, body: {} };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Тело запроса — не JSON" };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Тело запроса — объект {rootId} или {nodeIds}" };
  const b = raw as Record<string, unknown>;
  if (b.rootId !== undefined && (typeof b.rootId !== "string" || !b.rootId)) return { ok: false, error: "rootId — непустая строка" };
  for (const key of ["nodeIds", "frameIds"] as const) {
    const v = b[key];
    if (v === undefined) continue;
    if (!Array.isArray(v) || !v.length || !v.every((x) => typeof x === "string")) return { ok: false, error: `${key} — непустой массив строк` };
  }
  return { ok: true, body: { rootId: b.rootId, nodeIds: b.nodeIds, frameIds: b.frameIds } };
}

/** QA C-9: цель указана, но в документе её нет → текст ошибки (400); иначе null. Часть nodeIds может отсутствовать. */
export function missingPdfTarget(nodes: Record<string, unknown>, body: PdfTargetBody | null | undefined): string | null {
  const b = body && typeof body === "object" ? body : {};
  if (typeof b.rootId === "string" && !nodes[b.rootId]) return "Узел rootId не найден в документе";
  if (Array.isArray(b.nodeIds) && b.nodeIds.length && !ids(b.nodeIds).some((id) => nodes[id])) return "Ни один из nodeIds не найден в документе";
  return null;
}
