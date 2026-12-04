/**
 * Документ холста (этап 1, движок Excalidraw): чистые функции без БД и диска.
 * Сцена хранится по элементам (id/version/versionNonce), поэтому её можно сливать поэлементно —
 * та же модель, что у Excalidraw reconcileElements; сюда же позже ляжет patch/WebSocket (этап 5).
 */

export const CANVAS_DOC_FORMAT = "videal-canvas/excalidraw@1";
export const MAX_DOC_BYTES = 50 * 1024 * 1024;
export const MAX_ELEMENTS = 20000;

export type SceneElement = {
  id: string;
  type: string;
  version: number;
  versionNonce: number;
  isDeleted?: boolean;
  index?: string | null;
  fileId?: string | null;
  [key: string]: unknown;
};

/** Минимум appState, который общий для всех (вид/зум у каждого свой и не сохраняется). */
export type SceneAppState = {
  viewBackgroundColor?: string;
  gridModeEnabled?: boolean;
  gridSize?: number;
  gridStep?: number;
};

export type CanvasDoc = {
  format: string;
  elements: SceneElement[];
  appState: SceneAppState;
};

export class CanvasDocError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function emptyDoc(): CanvasDoc {
  return { format: CANVAS_DOC_FORMAT, elements: [], appState: { viewBackgroundColor: "#ffffff" } };
}

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Проверка и очистка сцены от клиента. Байты картинок (dataURL) в документ не пускаем. */
export function sanitizeDoc(input: unknown): CanvasDoc {
  if (!isObj(input)) throw new CanvasDocError(400, "Сцена не похожа на документ");
  const raw = input.elements;
  if (!Array.isArray(raw)) throw new CanvasDocError(400, "Нет списка элементов");
  if (raw.length > MAX_ELEMENTS) throw new CanvasDocError(413, `Слишком много объектов (больше ${MAX_ELEMENTS})`);
  const seen = new Set<string>();
  const elements: SceneElement[] = [];
  for (const el of raw) {
    if (!isObj(el)) throw new CanvasDocError(400, "Элемент сцены повреждён");
    const { id, type, version, versionNonce } = el;
    if (typeof id !== "string" || !ID_RE.test(id)) throw new CanvasDocError(400, "Некорректный id элемента");
    if (typeof type !== "string" || type.length > 40) throw new CanvasDocError(400, "Некорректный тип элемента");
    if (typeof version !== "number" || !Number.isFinite(version)) throw new CanvasDocError(400, "Нет версии элемента");
    if (seen.has(id)) continue;
    seen.add(id);
    const copy: SceneElement = {
      ...(el as Record<string, unknown>),
      id,
      type,
      version,
      versionNonce: typeof versionNonce === "number" && Number.isFinite(versionNonce) ? versionNonce : 0,
    };
    for (const [k, v] of Object.entries(copy)) {
      if (typeof v === "string" && v.startsWith("data:") && v.length > 1024) delete copy[k];
    }
    elements.push(copy);
  }
  const appIn = isObj(input.appState) ? input.appState : {};
  const appState: SceneAppState = {};
  if (typeof appIn.viewBackgroundColor === "string" && appIn.viewBackgroundColor.length <= 40) {
    appState.viewBackgroundColor = appIn.viewBackgroundColor;
  }
  if (typeof appIn.gridModeEnabled === "boolean") appState.gridModeEnabled = appIn.gridModeEnabled;
  if (typeof appIn.gridSize === "number" && appIn.gridSize > 0 && appIn.gridSize <= 200) appState.gridSize = appIn.gridSize;
  if (typeof appIn.gridStep === "number" && appIn.gridStep > 0 && appIn.gridStep <= 100) appState.gridStep = appIn.gridStep;
  return { format: CANVAS_DOC_FORMAT, elements, appState };
}

export function parseDoc(text: string): CanvasDoc {
  const parsed = JSON.parse(text) as unknown;
  return sanitizeDoc(parsed);
}

export function liveElementCount(doc: CanvasDoc) {
  return doc.elements.filter((el) => !el.isDeleted).length;
}

/**
 * Защита от стирания (BUG-01): сохранение, после которого в непустой сцене не остаётся ни одного живого
 * элемента, принимается только с явным clear=1 (UI «удалить всё»). Иначе это почти наверняка
 * пустая сцена от размонтированного редактора — такой PUT отклоняется (422), данные на диске не трогаем.
 */
export function needsExplicitClear(current: CanvasDoc, next: CanvasDoc): boolean {
  return liveElementCount(current) > 0 && liveElementCount(next) === 0;
}

/** fileId картинок, на которые ссылаются живые элементы. */
export function referencedFileIds(doc: CanvasDoc): string[] {
  const ids = new Set<string>();
  for (const el of doc.elements) {
    if (!el.isDeleted && el.type === "image" && typeof el.fileId === "string") ids.add(el.fileId);
  }
  return [...ids];
}

/**
 * Поэлементное слияние (правило Excalidraw): побеждает бо́льшая version, при равной — меньший versionNonce.
 * Удалённые элементы остаются «надгробиями» (isDeleted), чтобы удаление не воскресало при слиянии.
 */
export function mergeElements(local: SceneElement[], remote: SceneElement[]): SceneElement[] {
  const byId = new Map<string, SceneElement>();
  const order: string[] = [];
  const take = (el: SceneElement) => {
    const cur = byId.get(el.id);
    if (!cur) {
      byId.set(el.id, el);
      order.push(el.id);
      return;
    }
    if (el.version > cur.version || (el.version === cur.version && el.versionNonce < cur.versionNonce)) {
      byId.set(el.id, el);
    }
  };
  remote.forEach(take);
  local.forEach(take);
  const merged = order.map((id) => byId.get(id)!);
  const hasIndex = merged.every((el) => typeof el.index === "string" && el.index);
  if (hasIndex) {
    merged.sort((a, b) => (a.index! < b.index! ? -1 : a.index! > b.index! ? 1 : a.id < b.id ? -1 : 1));
  }
  return merged;
}

export function mergeDocs(local: CanvasDoc, remote: CanvasDoc): CanvasDoc {
  return {
    format: CANVAS_DOC_FORMAT,
    elements: mergeElements(local.elements, remote.elements),
    appState: { ...remote.appState, ...local.appState },
  };
}
