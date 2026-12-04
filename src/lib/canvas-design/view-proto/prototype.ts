/**
 * Граф прототипа: одна реакция «по клику» на узле и стартовый фрейм страницы.
 * Поля необязательные: старый документ без них открывается как есть.
 */

export type ProtoAction = "navigate" | "back" | "url";
export type ProtoAnimation = "instant" | "dissolve" | "slide";

export type PrototypeLink = {
  action: ProtoAction;
  targetId: string | null;
  url: string | null;
  animation: ProtoAnimation;
};

export type ProtoNode = {
  id: string;
  type: string;
  parentId: string | null;
  index?: string;
  name?: string;
  x?: number;
  y?: number;
  visible?: boolean;
  prototype?: unknown;
  prototypeStart?: unknown;
};

export type Transition = {
  fromId: string;
  action: ProtoAction;
  animation: ProtoAnimation;
  /** Фрейм назначения, если «перейти к» и фрейм есть на этой странице. */
  targetId: string | null;
  url: string | null;
  broken: boolean;
};

export type FlowEdge = { fromId: string; toId: string; animation: ProtoAnimation };

export type PresentCursor = { frameId: string; stack: string[] };

export type PresentMove = {
  cursor: PresentCursor;
  animation: ProtoAnimation;
  openUrl: string | null;
};

const ACTIONS = new Set<ProtoAction>(["navigate", "back", "url"]);
const ANIMS = new Set<ProtoAnimation>(["instant", "dissolve", "slide"]);
const STACK_CAP = 64;

function cmpNode(a: ProtoNode, b: ProtoNode) {
  const ia = a.index ?? "";
  const ib = b.index ?? "";
  if (ia < ib) return -1;
  if (ia > ib) return 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function indexOf(nodes: readonly ProtoNode[]) {
  const byId = new Map<string, ProtoNode>();
  const kids = new Map<string, ProtoNode[]>();
  for (const n of nodes) {
    byId.set(n.id, n);
    if (!n.parentId || n.type === "page") continue;
    const list = kids.get(n.parentId);
    if (list) list.push(n);
    else kids.set(n.parentId, [n]);
  }
  for (const list of kids.values()) list.sort(cmpNode);
  return { byId, kids };
}

function pageOfNode(byId: Map<string, ProtoNode>, id: string): string | null {
  const seen = new Set<string>();
  let cur: string | null = id;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const n = byId.get(cur);
    if (!n) return null;
    if (n.type === "page") return n.id;
    cur = n.parentId;
  }
  return null;
}

/** Фреймы страницы в порядке дерева: родитель раньше детей. */
export function framesOnPage(nodes: readonly ProtoNode[], pageId: string): ProtoNode[] {
  const { kids } = indexOf(nodes);
  const out: ProtoNode[] = [];
  const walk = (id: string) => {
    for (const child of kids.get(id) ?? []) {
      if (child.type === "frame") out.push(child);
      walk(child.id);
    }
  };
  walk(pageId);
  return out;
}

export function readLink(raw: unknown): PrototypeLink | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (o.trigger !== undefined && o.trigger !== "click") return null;
  if (typeof o.action !== "string" || !ACTIONS.has(o.action as ProtoAction)) return null;
  const animation = typeof o.animation === "string" && ANIMS.has(o.animation as ProtoAnimation) ? (o.animation as ProtoAnimation) : "instant";
  const targetId = typeof o.targetId === "string" && o.targetId.trim() ? o.targetId.trim() : null;
  const url = typeof o.url === "string" && o.url.trim() ? o.url.trim().slice(0, 2048) : null;
  return { action: o.action as ProtoAction, targetId, url, animation };
}

export function linkRecord(link: PrototypeLink): Record<string, unknown> {
  const out: Record<string, unknown> = { trigger: "click", action: link.action, animation: link.animation };
  if (link.action === "navigate" && link.targetId) out.targetId = link.targetId;
  if (link.action === "url" && link.url) out.url = link.url;
  return out;
}

export function readStartId(raw: unknown): string | null {
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

/** http(s) только. javascript: и прочие схемы не открываются. */
export function openableUrl(raw: string | null): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s || s.length > 2048) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Дописать https://, если схемы нет. Опасные схемы становятся пустой строкой. */
export function normalizeUrl(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return openableUrl(s) ?? "";
  if (/\s/.test(s)) return "";
  return openableUrl(`https://${s}`) ?? "";
}

export function resolveStart(nodes: readonly ProtoNode[], pageId: string, startRaw: unknown): string | null {
  const frames = framesOnPage(nodes, pageId);
  if (!frames.length) return null;
  const id = readStartId(startRaw);
  if (id && frames.some((f) => f.id === id)) return id;
  return frames[0].id;
}

export function buildTransitions(nodes: readonly ProtoNode[], pageId: string): Transition[] {
  const { byId } = indexOf(nodes);
  const frameIds = new Set(framesOnPage(nodes, pageId).map((f) => f.id));
  const out: Transition[] = [];
  for (const n of nodes) {
    if (n.type === "page") continue;
    if (pageOfNode(byId, n.id) !== pageId) continue;
    const link = readLink(n.prototype);
    if (!link) continue;
    if (link.action === "navigate") {
      const ok = Boolean(link.targetId && frameIds.has(link.targetId));
      out.push({ fromId: n.id, action: "navigate", animation: link.animation, targetId: ok ? link.targetId : null, url: null, broken: !ok });
    } else if (link.action === "back") {
      out.push({ fromId: n.id, action: "back", animation: link.animation, targetId: null, url: null, broken: false });
    } else {
      const url = openableUrl(link.url);
      out.push({ fromId: n.id, action: "url", animation: link.animation, targetId: null, url, broken: !url });
    }
  }
  return out;
}

/** Рёбра «перейти к» между существующими фреймами страницы. */
export function flowEdges(transitions: readonly Transition[]): FlowEdge[] {
  const out: FlowEdge[] = [];
  for (const t of transitions) {
    if (t.action === "navigate" && t.targetId) out.push({ fromId: t.fromId, toId: t.targetId, animation: t.animation });
  }
  return out;
}

/**
 * Куда ведёт клик по узлу. null — реакции нет (презентация может листать дальше сама).
 * Битая ссылка остаётся на месте и не открывает адрес.
 */
export function presentClick(cursor: PresentCursor, fromId: string, transitions: readonly Transition[]): PresentMove | null {
  const t = transitions.find((item) => item.fromId === fromId);
  if (!t) return null;
  if (t.broken) return { cursor, animation: "instant", openUrl: null };
  if (t.action === "url" && t.url) return { cursor, animation: t.animation, openUrl: t.url };
  if (t.action === "back") {
    if (!cursor.stack.length) return { cursor, animation: "instant", openUrl: null };
    const frameId = cursor.stack[cursor.stack.length - 1];
    return { cursor: { frameId, stack: cursor.stack.slice(0, -1) }, animation: t.animation, openUrl: null };
  }
  if (t.action === "navigate" && t.targetId) {
    if (t.targetId === cursor.frameId) return { cursor, animation: t.animation, openUrl: null };
    const stack = [...cursor.stack, cursor.frameId];
    if (stack.length > STACK_CAP) stack.splice(0, stack.length - STACK_CAP);
    return { cursor: { frameId: t.targetId, stack }, animation: t.animation, openUrl: null };
  }
  return { cursor, animation: "instant", openUrl: null };
}

/** Экраны показа: фреймы прямо на странице, слева направо. Скрытые не входят. Если таких нет — вложенные. */
export function presentFrames(nodes: readonly ProtoNode[], pageId: string): ProtoNode[] {
  const frames = framesOnPage(nodes, pageId).filter((f) => f.visible !== false);
  const top = frames.filter((f) => f.parentId === pageId);
  const list = top.length ? top : frames;
  return [...list].sort((a, b) => (a.x ?? 0) - (b.x ?? 0) || (a.y ?? 0) - (b.y ?? 0) || cmpNode(a, b));
}

/** С какого фрейма открывать показ. Стартовый может быть вложенным. */
export function presentEntry(nodes: readonly ProtoNode[], want?: { pageId?: string | null }): { pageId: string; frameId: string } | null {
  // QA C-7: показ с текущей страницы редактора и её «Стартового фрейма»; страница без фреймов — как раньше, первая с фреймами
  const asked = want?.pageId ? nodes.find((n) => n.id === want.pageId && n.type === "page") : undefined;
  const rest = nodes.filter((n) => n.type === "page" && n !== asked).sort(cmpNode);
  const pages = asked ? [asked, ...rest] : rest;
  for (const page of pages) {
    const frames = presentFrames(nodes, page.id);
    if (!frames.length) continue;
    const start = resolveStart(nodes, page.id, page.prototypeStart);
    const node = start ? nodes.find((n) => n.id === start) : undefined;
    if (start && node && node.visible !== false) return { pageId: page.id, frameId: start };
    return { pageId: page.id, frameId: frames[0].id };
  }
  return null;
}

/** Соседний экран по порядку. null — край, остаёмся. Чужой id: вперёд к первому, назад к последнему. */
export function presentLinear(frameIds: readonly string[], frameId: string, dir: 1 | -1): string | null {
  if (!frameIds.length) return null;
  const i = frameIds.indexOf(frameId);
  if (i < 0) return dir > 0 ? frameIds[0] : frameIds[frameIds.length - 1];
  const j = i + dir;
  if (j < 0 || j >= frameIds.length) return null;
  return frameIds[j];
}

/** Листание сбрасывает стопку «назад»: это не шаг прототипа. */
export function presentLinearCursor(cursor: PresentCursor, frameIds: readonly string[], dir: 1 | -1): PresentCursor | null {
  const frameId = presentLinear(frameIds, cursor.frameId, dir);
  if (!frameId) return null;
  return { frameId, stack: [] };
}

/** Узел со связью под курсором: сам или ближайший предок. */
export function reactionSource(nodes: readonly ProtoNode[], hitId: string | null, transitions: readonly Transition[]): string | null {
  if (!hitId) return null;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const linked = new Set(transitions.map((t) => t.fromId));
  const seen = new Set<string>();
  let cur: string | null = hitId;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    if (linked.has(cur)) return cur;
    const n = byId.get(cur);
    if (!n || n.type === "page") return null;
    cur = n.parentId;
  }
  return null;
}

/** Вписать прямоугольник фрейма в окно. Координаты — как у вида холста: экран = мир * scale + сдвиг. */
export function fitPresent(
  box: { x: number; y: number; w: number; h: number },
  viewport: { w: number; h: number },
  pad = 48,
): { x: number; y: number; scale: number } {
  const innerW = Math.max(1, viewport.w - pad * 2);
  const innerH = Math.max(1, viewport.h - pad * 2);
  const scale = Math.max(0.01, Math.min(innerW / Math.max(1, box.w), innerH / Math.max(1, box.h)));
  return {
    scale,
    x: viewport.w / 2 - (box.x + box.w / 2) * scale,
    y: viewport.h / 2 - (box.y + box.h / 2) * scale,
  };
}

/** Ссылка «Презентация» из редактора: показ начинается со страницы pageId (QA C-7). */
export function presentHref(canvasId: string, pageId?: string | null): string {
  const base = `/canvas/${canvasId}/present`;
  return pageId ? `${base}?page=${encodeURIComponent(pageId)}` : base;
}

/** ?page= из адреса показа: только похожий на id узла, иначе null. */
export function readPresentPage(raw: unknown): string | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null;
}
