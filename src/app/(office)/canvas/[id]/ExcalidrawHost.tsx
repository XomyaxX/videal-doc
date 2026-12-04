"use client";

// ПЕРВЫМ: путь к локальным шрифтам до вычисления модуля Excalidraw (см. excalidraw-asset-path.ts).
import "./excalidraw-asset-path";
import { fmtOmsk } from "@/lib/canvas-time";
import "@excalidraw/excalidraw/index.css";
import "./canvas.css";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CaptureUpdateAction,
  Excalidraw,
  FONT_FAMILY,
  MainMenu,
  convertToExcalidrawElements,
  exportToBlob,
  exportToSvg,
  getSceneVersion,
  reconcileElements,
  restoreElements,
  viewportCoordsToSceneCoords,
} from "@excalidraw/excalidraw";
import type { AppState, BinaryFileData, BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { ArrowLeft, ArrowUpRight, Check, Circle, Eye, X, Download, Eraser, Hand, Heading, History, ImageIcon, ImagePlus, Layers, LayoutTemplate, MessageSquare, MousePointer2, PenLine, Square, SquareDashed, StickyNote, Type } from "lucide-react";
import { TemplateGallery } from "../templates/TemplateGallery"; // волна 5, п.52
import { TEMPLATES_ENABLED, type CanvasTemplate } from "@/lib/canvas-templates/catalog";
import { buildBoardElements, centeredOrigin } from "@/lib/canvas-templates/board";
import { MOODBOARD_DEFAULT_APPSTATE } from "@/lib/canvas-moodboard-defaults"; // волна 5, п.61
import { LayersPanel } from "./LayersPanel";
import { mergeElements, type CanvasDoc, type SceneElement } from "@/lib/canvas-doc";
import type { CanvasRole } from "@/lib/canvas-access";
import { boardDescribe, boardFind, boardHit, boardOffset, boardPinPoint, boardScrollFor, boardView, boardViewportCenter, type BoardEl } from "@/lib/canvas-board-anchors";
import { CommentLayer, type PinAnchors } from "../access/CommentLayer";
import { CommentsPanel } from "../access/CommentsPanel";
import { useCanvasComments, type Thread } from "../access/useCanvasComments";
import { Avatar } from "../access/Avatar";
import { CANVAS_STILL_FRAME_MIMES, formatMb, isCanvasImageFile, isCanvasVideoFile, type CanvasLimits } from "@/lib/canvas-media";
import { sniffMedia, videoPoster } from "@videal-doc/canvas-assets/browser";
import { isVideoAssetMeta, useCanvasAssets } from "@/lib/canvas-video-assets";
import { isRenderableExcalidrawImageMime, moodboardVideoOverlayBox, videoPlaceholderDataURL } from "@/lib/canvas-moodboard-video-box";
import { MoodboardVideoOverlay } from "./MoodboardVideoOverlay";
import { MoodboardGifOverlay } from "./MoodboardGifOverlay";
import { listMoodboardGifs, type MoodboardGifEl } from "@/lib/canvas-gif-moodboard";
import { moodboardMarqueeSelection, type MarqueeBox, type MarqueeElement } from "@/lib/canvas-moodboard-marquee";
import { isFieldTarget, markerStyle, moodboardHotkey, nextStickyPos } from "@/lib/canvas-moodboard-hotkeys";
import { clickSelectFallback, isPlainClick, isShiftClick, shiftClickAdd, type ClickElement } from "@/lib/canvas-moodboard-click";
import { SECTIONS_ENABLED, SECTION_COLORS, newSectionPatch, planSectionSync, sectionColor, selectedSection, withSectionColor, type SectionElement } from "@/lib/canvas-moodboard-sections";
import { CONNECTORS_ENABLED, CONNECTOR_APPSTATE, arrowForLabel, planConnect, withBoundArrow, type ConnectEl } from "@/lib/canvas-moodboard-connectors";

/** Волна 1, п.3: элемент Excalidraw → вход чистой функции рамки. */
function toMarqueeElement(e: ExcalidrawElement): MarqueeElement {
  return {
    id: e.id,
    type: e.type,
    x: e.x,
    y: e.y,
    width: e.width,
    height: e.height,
    angle: e.angle,
    groupIds: e.groupIds,
    frameId: e.frameId,
    isDeleted: e.isDeleted,
    locked: e.locked,
    containerId: "containerId" in e ? e.containerId : null,
    points: "points" in e ? e.points : undefined,
  };
}
import { postCanvasUpload } from "@/lib/canvas-upload-client";
import { ShareButton } from "../access/ShareDialog"; // 2.1-a
import { PointerSmoother, frameElement, planAnimations, substituteTargets, type ElAnim } from "@/lib/canvas-smooth";
import { RemoteCursorsOverlay, sceneToViewport, type OverlayCursor } from "@/lib/canvas-presence/dom/RemoteCursorsOverlay";
import { rootElement, rootHasClass } from "@/lib/theme";


export type EditorProps = {
  canvasId: string;
  title: string;
  initialVersion: number;
  initialDoc: CanvasDoc;
  assets: { id?: string; assetKey: string; mime: string; kind?: string; width: number; height: number }[];
  canEdit: boolean;
  canManage: boolean;
  meId: string;
  links: { departmentName: string; workBoardTaskTitle: string };
  /** Лимиты загрузки с сервера (canvasLimits): типы фото и размер из CANVAS_MAX_IMAGE_MB. */
  limits: CanvasLimits;
  /** 2.1-a: видимость файла — для кнопки «Поделиться». */
  visibility?: string;
  /** 13.11 (п.6): роль на файл — комментировать может commenter+ (раньше UI пускал только editor). */
  role?: CanvasRole;
};

type SaveState = "saved" | "dirty" | "saving" | "error" | "readonly";

const STICKY_COLORS = [
  { name: "Жёлтый", bg: "#ffec99" },
  { name: "Розовый", bg: "#fcc2d7" },
  { name: "Зелёный", bg: "#b2f2bb" },
  { name: "Голубой", bg: "#a5d8ff" },
  { name: "Оранжевый", bg: "#ffd8a8" },
  { name: "Сиреневый", bg: "#d0bfff" },
];

const SAVE_DEBOUNCE_MS = 1500;
/** Совместная работа (мудборд): когда на файле есть соавторы — сохраняем почти сразу и чаще спрашиваем сервер. */
const LIVE_SAVE_DEBOUNCE_MS = 250;
const LIVE_POLL_PEERS_MS = 500;
const LIVE_POLL_ALONE_MS = 1500;
const LIVE_POLL_HIDDEN_MS = 5000;
/** Плавность: пока кто-то двигает мышью (я или соавтор), POST /live чаще — указатель приходит каждые ~0,12 с. */
const LIVE_POLL_FAST_MS = 120;
const LIVE_FAST_HOLD_MS = 1500;
/** При соавторах длинное перетаскивание сохраняется по ходу (не реже раза в 0,7 с), а не только после отпускания. */
const LIVE_SAVE_MAX_WAIT_MS = 700;
const PEER_COLORS = ["#e8590c", "#2f9e44", "#1971c2", "#9c36b5", "#c2255c", "#0c8599", "#f08c00", "#5f3dc4"];

type LivePeerDto = {
  id: string;
  userId: string;
  name: string;
  pointer: { x: number; y: number; tool: "pointer" | "laser" } | null;
  button: "up" | "down";
  selected: string[];
  viewport?: { cx: number; cy: number; zoom: number } | null;
  following?: string | null;
  avatar?: string | null;
  editing: boolean;
};

function peerColor(userId: string) {
  let h = 0;
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  return PEER_COLORS[h % PEER_COLORS.length];
}

function shortName(full: string) {
  const [last, first, middle] = full.trim().split(/\s+/);
  if (!first) return last || "Сотрудник";
  return `${last} ${first[0]}.${middle ? ` ${middle[0]}.` : ""}`;
}
const THUMB_EVERY_MS = 60_000;

function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function dataURLToBlob(dataURL: string): Blob {
  const [head, b64] = dataURL.split(",");
  const mime = /data:([^;]+)/.exec(head)?.[1] || "application/octet-stream";
  const bin = atob(b64 || "");
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function sharedAppState(app: AppState) {
  return {
    viewBackgroundColor: app.viewBackgroundColor,
    gridModeEnabled: app.gridModeEnabled,
    gridSize: app.gridSize,
    gridStep: app.gridStep,
  };
}

export function ExcalidrawHost(props: EditorProps) {
  const { canvasId, canEdit, limits } = props;
  const canvasAssets = useCanvasAssets();
  const hostRef = useRef<HTMLDivElement>(null);
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [remoteCursors, setRemoteCursors] = useState<OverlayCursor[]>([]);
  const lastOverlayKeyRef = useRef("");
  const [saveState, setSaveState] = useState<SaveState>(canEdit ? "saved" : "readonly");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [side, setSide] = useState<null | "layers" | "comments">(null);
  const [tplOpen, setTplOpen] = useState(false); // волна 5, п.52
  const role: CanvasRole = props.role ?? (canEdit ? "editor" : "viewer");
  // п.6: комментарии мудборда — общий стек с дизайном (пины к точке/объекту, ответы, «Решено», @, «добавить комментатором»)
  const [commentsRev, setCommentsRev] = useState<number | undefined>(undefined);
  const comments = useCanvasComments(canvasId, role, props.meId, commentsRev);
  // п.5: «следовать за» соавтором (userId) и кто следует за мной
  const [following, setFollowing] = useState<string | null>(null);
  const followingRef = useRef<string | null>(null);
  useEffect(() => {
    followingRef.current = following;
  }, [following]);
  const [view, setView] = useState(0); // тик перерисовки бейджей при пане/зуме
  const [exportOpen, setExportOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<string>("selection");
  // Тема Excalidraw = тема CRM (класс "dark" на <html>, его ставит saveThemeMode/themeInitScript).
  const [crmTheme, setCrmTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    const d = rootElement();
    const sync = () => setCrmTheme(rootHasClass("dark") ? "dark" : "light");
    sync();
    if (!d) return; // P2-05
    const mo = new MutationObserver(sync);
    mo.observe(d, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);

  const versionRef = useRef(props.initialVersion);
  const savedSceneVersion = useRef<number>(-1);
  const savedBg = useRef<string>("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const again = useRef(false);
  const knownAssets = useRef(new Set(props.assets.map((a) => a.assetKey)));
  const uploading = useRef(new Set<string>());
  const loadedFiles = useRef(new Set<string>());
  const lastThumb = useRef(0);
  const dirtyRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const viewKey = useRef("");
  const seenKey = useRef("");
  const stickyCount = useRef(0);
  // BUG-01: сцена для сохранения — из ref последнего onChange (живой редактор), а не из excalidrawAPI:
  // после размонтирования API отдаёт пустую сцену. Из размонтированного редактора ничего не шлём,
  // кроме одного финального сохранения последней настоящей сцены (см. эффект размонтирования).
  const latestRef = useRef<{ elements: readonly ExcalidrawElement[]; appState: ReturnType<typeof sharedAppState> } | null>(null);
  const savedLiveRef = useRef(props.initialDoc.elements.filter((e) => !e.isDeleted).length);
  const unmountedRef = useRef(false);
  const inFlightP = useRef<Promise<void> | null>(null);
  // совместная работа (см. «совместная работа» ниже)
  const pointerRef = useRef<{ x: number; y: number; tool: "pointer" | "laser" } | null>(null);
  const buttonRef = useRef<"up" | "down">("up");
  const peersCountRef = useRef(0);
  const pulling = useRef(false);
  const [peers, setPeers] = useState<LivePeerDto[]>([]);
  // плавность (см. src/lib/canvas-smooth.ts): анимации чужих объектов, сглаженные указатели соавторов, цикл кадров
  const animsRef = useRef(new Map<string, ElAnim<ExcalidrawElement>>());
  const smoothersRef = useRef(new Map<string, PointerSmoother>());
  const peerMetaRef = useRef(new Map<string, { collab: Record<string, unknown>; tool: "pointer" | "laser"; hasPointer: boolean }>());
  const metaDirtyRef = useRef(false);
  const kickLoopRef = useRef<() => void>(() => {});
  const liveKickRef = useRef<() => void>(() => {});
  const lastOwnMoveRef = useRef(0);
  const pendingSinceRef = useRef<number | null>(null);

  const initialData = useMemo(
    () => ({
      elements: restoreElements(props.initialDoc.elements as unknown as ExcalidrawElement[], null),
      appState: {
        ...props.initialDoc.appState,
        viewModeEnabled: !canEdit,
        currentItemFontFamily: FONT_FAMILY.Nunito,
        // Волна 4, п.58: «Связь» (X / A) по умолчанию — локоть с привязкой к сторонам, как коннектор FigJam.
        ...(CONNECTORS_ENABLED ? CONNECTOR_APPSTATE : {}),
        // Волна 5, п.61: новые фигуры и стрелки ровные (architect), как в FigJam; старые элементы не меняются.
        ...MOODBOARD_DEFAULT_APPSTATE,
      },
      scrollToContent: true,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // ---------- картинки ----------
  const loadFiles = useCallback(
    async (a: ExcalidrawImperativeAPI, keys: string[]) => {
      const todo = keys.filter((k) => !loadedFiles.current.has(k) && !a.getFiles()[k]);
      todo.forEach((k) => loadedFiles.current.add(k));
      const batch: BinaryFileData[] = [];
      const recovered: string[] = [];
      const queue = [...todo];
      const asFile = (key: string, mime: string, dataURL: string): BinaryFileData => ({
        id: key as BinaryFileData["id"],
        mimeType: mime as BinaryFileData["mimeType"],
        dataURL: dataURL as BinaryFileData["dataURL"],
        created: Date.now(),
        lastRetrieved: Date.now(),
      });
      const placeholder = (key: string) => {
        const meta = canvasAssets.get(key);
        recovered.push(key);
        return asFile(key, "image/svg+xml", videoPlaceholderDataURL(meta?.width || 640, meta?.height || 360));
      };
      const worker = async () => {
        while (queue.length) {
          const key = queue.shift()!;
          const video = isVideoAssetMeta(canvasAssets.get(key));
          try {
            const res = await fetch(`/api/canvas/${canvasId}/assets/${encodeURIComponent(key)}`);
            const blob = res.ok ? await res.blob() : null;
            knownAssets.current.add(key);
            if (blob && isRenderableExcalidrawImageMime(blob.type)) {
              batch.push(asFile(key, blob.type || "image/jpeg", await blobToDataURL(blob)));
            } else if (video || (blob && (blob.type || "").toLowerCase().startsWith("video/"))) {
              batch.push(placeholder(key));
            } else {
              continue;
            }
            if (batch.length >= 8) a.addFiles(batch.splice(0));
          } catch {
            if (video) {
              knownAssets.current.add(key);
              batch.push(placeholder(key));
            }
          }
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (batch.length) a.addFiles(batch);
      if (recovered.length) {
        const want = new Set(recovered);
        a.updateScene({
          elements: a.getSceneElementsIncludingDeleted().map((e) =>
            e.type === "image" && e.fileId && want.has(e.fileId) && e.status === "error" ? { ...e, status: "saved" as const } : e,
          ),
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      }
    },
    [canvasAssets, canvasId],
  );

  const uploadBlob = useCallback(
    async (blob: Blob, name: string, key?: string) => {
      const res = await postCanvasUpload(`/api/canvas/${canvasId}/assets`, blob, name, key ? { key } : {});
      const json = (await res.json().catch(() => ({}))) as { key?: string; error?: string };
      if (!res.ok || !json.key) throw new Error(json.error || `Фото не загрузилось (${res.status})`);
      knownAssets.current.add(json.key);
      return json.key;
    },
    [canvasId],
  );

  // Оригинал уходит на сервер ДО того, как Excalidraw уменьшит картинку; id файла = ключ с сервера (sha256).
  // GIF (и др. CANVAS_STILL_FRAME_MIMES): на холст — первый кадр PNG с сервера вместо локального dataURL; оригинал — «Оригинал фото».
  const stillFrames = useRef(new Set<string>());
  const generateIdForFile = useCallback(
    async (file: File) => {
      if (!canEdit) throw new Error("Только просмотр");
      const fail = (msg: string) => {
        setNotice(msg);
        throw new Error(msg);
      };
      // типы и лимиты — только из limits сервера; видео — постер на сцену, ролик по ?original=1
      const isSvg = file.type === "image/svg+xml" || /\.svg$/i.test(file.name || "");
      const isVideo = !!limits.video?.enabled && isCanvasVideoFile(file);
      const okType = isVideo || (isSvg ? !!limits.svg?.enabled : isCanvasImageFile(file) && (!file.type || limits.imageMimes.includes(file.type)));
      if (!okType) fail(`Можно только ${limits.label}`);
      const kind = isVideo ? sniffMedia(new Uint8Array(await file.slice(0, 4096).arrayBuffer()), file.name).kind : isSvg ? "svg" : "image";
      const max = kind === "video" ? limits.video?.maxBytes ?? 0 : isSvg ? (limits.svg?.maxBytes ?? limits.maxImageBytes) : limits.maxImageBytes;
      if (file.size > max) fail(`«${file.name || "Файл"}» больше ${formatMb(max)}`);
      try {
        const extra: Record<string, string | Blob> = {};
        let upload: Blob = file;
        let uploadName = file.name || "photo";
        if (kind === "video") {
          try {
            const poster = await videoPoster(file, { maxBytes: max });
            extra.poster = poster.png;
          } catch (e) {
            fail((e as Error).message || "Не удалось открыть видео");
          }
        }
        const res = await postCanvasUpload(`/api/canvas/${canvasId}/assets`, upload, uploadName, extra);
        const json = (await res.json().catch(() => ({}))) as { key?: string; id?: string; mime?: string; kind?: string; width?: number; height?: number; error?: string };
        const key = json.key;
        if (!res.ok || !key) fail(json.error || `Файл не загрузился (${res.status})`);
        if (!key) throw new Error(json.error || "Файл не загрузился");
        knownAssets.current.add(key);
        if (CANVAS_STILL_FRAME_MIMES.includes(file.type) || isSvg || kind === "video") stillFrames.current.add(key);
        canvasAssets.register({ id: json.id, assetKey: key, mime: json.mime || file.type || "", kind: json.kind || (kind === "video" ? "video" : (CANVAS_STILL_FRAME_MIMES.includes(file.type) || file.type === "image/gif" ? "gif" : "image")), width: json.width, height: json.height });
        return key;
      } catch (error) {
        setNotice((error as Error).message);
        throw error;
      }
    },
    [canEdit, canvasAssets, canvasId, limits, uploadBlob],
  );
  // после того как Excalidraw добавил свой файл — подменяем его кадром PNG с сервера
  useEffect(() => {
    if (!api) return;
    const t = setInterval(() => {
      if (!stillFrames.current.size) return;
      for (const key of [...stillFrames.current]) {
        if (!api.getFiles()[key]) continue;
        stillFrames.current.delete(key);
        void fetch(`/api/canvas/${canvasId}/assets/${encodeURIComponent(key)}`)
          .then(async (res) => {
            const blob = res.ok ? await res.blob() : null;
            if (blob && isRenderableExcalidrawImageMime(blob.type)) {
              api.addFiles([
                {
                  id: key as BinaryFileData["id"],
                  mimeType: (blob.type || "image/png") as BinaryFileData["mimeType"],
                  dataURL: (await blobToDataURL(blob)) as BinaryFileData["dataURL"],
                  created: Date.now(),
                  lastRetrieved: Date.now(),
                },
              ]);
              return;
            }
            if (isVideoAssetMeta(canvasAssets.get(key)) || (blob && (blob.type || "").toLowerCase().startsWith("video/"))) {
              const meta = canvasAssets.get(key);
              api.addFiles([
                {
                  id: key as BinaryFileData["id"],
                  mimeType: "image/svg+xml" as BinaryFileData["mimeType"],
                  dataURL: videoPlaceholderDataURL(meta?.width || 640, meta?.height || 360) as BinaryFileData["dataURL"],
                  created: Date.now(),
                  lastRetrieved: Date.now(),
                },
              ]);
            }
          })
          .catch(() => null);
      }
    }, 300);
    return () => clearInterval(t);
  }, [api, canvasAssets, canvasId]);

  // Картинки, вставленные из другого холста (буфер Excalidraw), приходят с чужим id и dataURL — догружаем.
  const uploadForeignFiles = useCallback(
    (files: BinaryFiles) => {
      for (const f of Object.values(files)) {
        if (knownAssets.current.has(f.id) || uploading.current.has(f.id) || !f.dataURL) continue;
        uploading.current.add(f.id);
        uploadBlob(dataURLToBlob(f.dataURL), "pasted", f.id)
          .catch((e) => setNotice((e as Error).message))
          .finally(() => uploading.current.delete(f.id));
      }
    },
    [uploadBlob],
  );

  // ---------- сохранение ----------
  const makeBody = useCallback((a: ExcalidrawImperativeAPI | null) => {
    const src = latestRef.current;
    if (!src && (!a || unmountedRef.current)) return null;
    // Кадры анимации чужих объектов — только на экране: на сервер уходит итоговое состояние.
    const raw = substituteTargets(src ? src.elements : a!.getSceneElementsIncludingDeleted(), animsRef.current);
    const shared = src ? src.appState : sharedAppState(a!.getAppState());
    // Картинка, чьи байты уже на сервере, — status "saved" (иначе Excalidraw считает её незагруженной).
    const elements = raw.map((e) =>
      e.type === "image" && e.status === "pending" && e.fileId && knownAssets.current.has(e.fileId) ? { ...e, status: "saved" as const } : e,
    );
    const live = raw.filter((e) => !e.isDeleted).length;
    return {
      sceneVersion: getSceneVersion(raw),
      bg: JSON.stringify(shared),
      live,
      // Вообще без элементов (даже без «удалённых») при непустой сохранённой сцене — это не действие
      // пользователя (удаление в UI оставляет isDeleted-элементы), а разобранный редактор: не отправляем.
      suspicious: raw.length === 0 && savedLiveRef.current > 0,
      // «Удалить всё» в живом редакторе: явный clear=1 (сервер иначе отклонит пустую сцену поверх непустой).
      clear: live === 0 && savedLiveRef.current > 0,
      body: { baseVersion: versionRef.current, doc: { elements, appState: shared } },
    };
  }, []);

  const saveThumb = useCallback(
    async (a: ExcalidrawImperativeAPI) => {
      if (Date.now() - lastThumb.current < THUMB_EVERY_MS) return;
      lastThumb.current = Date.now();
      const elements = a.getSceneElements();
      if (!elements.length) return;
      try {
        const blob = await exportToBlob({
          elements,
          appState: { ...a.getAppState(), exportBackground: true },
          files: a.getFiles(),
          maxWidthOrHeight: 480,
          mimeType: "image/png",
        });
        await fetch(`/api/canvas/${canvasId}/thumb`, { method: "POST", body: blob, headers: { "Content-Type": "image/png" } });
      } catch {
        /* превью необязательно */
      }
    },
    [canvasId],
  );

  // Сцена «по правде» (кадры анимаций → итоговые элементы) — для слияния и сохранения.
  const trueScene = useCallback(
    (a: ExcalidrawImperativeAPI) => substituteTargets(a.getSceneElementsIncludingDeleted(), animsRef.current) as OrderedExcalidrawElement[],
    [],
  );

  // Показать результат слияния: чужие перемещения/новые объекты — с анимацией (кадры только локально, без отправки).
  const applyMerged = useCallback(
    (a: ExcalidrawImperativeAPI, merged: readonly OrderedExcalidrawElement[], appState?: Record<string, unknown>) => {
      const now = performance.now();
      const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      let display: readonly OrderedExcalidrawElement[] = merged;
      if (reduce || document.visibilityState === "hidden") {
        animsRef.current = new Map();
      } else {
        const st = a.getAppState();
        const busy = new Set<string>();
        if (buttonRef.current === "down") for (const k of Object.keys(st.selectedElementIds)) if (st.selectedElementIds[k]) busy.add(k);
        for (const e of [st.editingTextElement, st.resizingElement, st.newElement]) if (e) busy.add(e.id);
        const shown = new Map(a.getSceneElementsIncludingDeleted().map((e) => [e.id, e]));
        const plan = planAnimations(shown, merged as readonly ExcalidrawElement[], animsRef.current, now, (id) => busy.has(id));
        animsRef.current = plan;
        if (plan.size) display = merged.map((e) => (plan.has(e.id) ? (frameElement(plan.get(e.id)!, now).el as OrderedExcalidrawElement) : e));
      }
      a.updateScene({ elements: display, ...(appState ? { appState: appState as never } : {}), captureUpdate: CaptureUpdateAction.NEVER });
      if (animsRef.current.size) kickLoopRef.current();
    },
    [],
  );

  const flush = useCallback(async () => {
    const a = api;
    if (!a || !canEdit || unmountedRef.current) return;
    if (inFlight.current) {
      again.current = true;
      return;
    }
    pendingSinceRef.current = null;
    const made = makeBody(a);
    if (!made || made.suspicious) return;
    const { sceneVersion, bg, body, live, clear } = made;
    if (sceneVersion === savedSceneVersion.current && bg === savedBg.current) {
      dirtyRef.current = false;
      setSaveState("saved");
      return;
    }
    inFlight.current = true;
    setSaveState("saving");
    let release: () => void = () => {};
    inFlightP.current = new Promise<void>((r) => (release = r));
    try {
      const res = await fetch(`/api/canvas/${canvasId}/doc${clear ? "?clear=1" : ""}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as {
        version?: number;
        error?: string;
        doc?: CanvasDoc;
        updatedByName?: string;
      };
      if (unmountedRef.current) return; // ответ пришёл уже после ухода со страницы — сцену не трогаем
      if (res.status === 409 && json.doc && typeof json.version === "number") {
        // Конфликт: сливаем по элементам (id/version/versionNonce) и сохраняем снова — ничего не теряется.
        const merged = reconcileElements(
          trueScene(a),
          restoreElements(json.doc.elements as unknown as ExcalidrawElement[], null) as never,
          a.getAppState(),
        );
        versionRef.current = json.version;
        applyMerged(a, merged);
        const keys = merged
          .filter((e) => e.type === "image" && !e.isDeleted && e.fileId)
          .map((e) => (e as { fileId: string }).fileId);
        void loadFiles(a, keys);
        if (peersCountRef.current === 0) {
          setNotice(`Подтянуты изменения${json.updatedByName ? ` (${json.updatedByName})` : ""} из другой вкладки — слито без потерь`);
        }
        again.current = true;
        return;
      }
      if (!res.ok || typeof json.version !== "number") throw new Error(json.error || `Ошибка ${res.status}`);
      versionRef.current = json.version;
      savedSceneVersion.current = sceneVersion;
      savedBg.current = bg;
      savedLiveRef.current = live;
      const changed = getSceneVersion(a.getSceneElementsIncludingDeleted()) !== sceneVersion;
      dirtyRef.current = changed;
      setSaveState(changed ? "dirty" : "saved");
      if (changed) again.current = true;
      void saveThumb(a);
    } catch (error) {
      setSaveState("error");
      setNotice((error as Error).message || "Не сохранилось");
    } finally {
      inFlight.current = false;
      release();
      inFlightP.current = null;
      if (again.current && !unmountedRef.current) {
        again.current = false;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void flush(), 300);
      }
    }
  }, [api, applyMerged, canEdit, canvasId, loadFiles, makeBody, saveThumb, trueScene]);

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    let delay = peersCountRef.current > 0 ? LIVE_SAVE_DEBOUNCE_MS : SAVE_DEBOUNCE_MS;
    if (peersCountRef.current > 0) {
      // длинное перетаскивание при соавторах: debounce не откладывает сохранение дольше LIVE_SAVE_MAX_WAIT_MS
      const now = Date.now();
      if (pendingSinceRef.current == null) pendingSinceRef.current = now;
      delay = Math.min(delay, Math.max(0, pendingSinceRef.current + LIVE_SAVE_MAX_WAIT_MS - now));
    }
    timer.current = setTimeout(() => void flush(), delay);
  }, [flush]);

  // ---------- совместная работа: присутствие, указатели и чужие правки без перезагрузки ----------
  // Обычный HTTP (POST /live ≈ 2 раза в секунду при соавторах): работает и в LAN, и через www.videal-doc.ru.
  // Версия на сервере выросла → GET /doc и слияние по элементам (reconcileElements: id/version/versionNonce),
  // то же слияние, что и при 409, — свои несохранённые правки не теряются.
  const pullRemote = useCallback(
    async (a: ExcalidrawImperativeAPI, remoteVersion: number) => {
      if (pulling.current || inFlight.current || unmountedRef.current || remoteVersion <= versionRef.current) return;
      pulling.current = true;
      try {
        const res = await fetch(`/api/canvas/${canvasId}/doc`, { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json().catch(() => ({}))) as { version?: number; doc?: CanvasDoc };
        if (unmountedRef.current || !json.doc || typeof json.version !== "number") return;
        // Пока ходили за сценой, ушло своё сохранение — его ответ (или 409) сам приведёт версию в порядок.
        if (inFlight.current || json.version <= versionRef.current) return;
        const local = trueScene(a);
        const wasClean = !dirtyRef.current && getSceneVersion(local) === savedSceneVersion.current;
        const merged = reconcileElements(local, restoreElements(json.doc.elements as unknown as ExcalidrawElement[], null) as never, a.getAppState());
        versionRef.current = json.version;
        const remoteBg = json.doc.appState as Partial<ReturnType<typeof sharedAppState>> | undefined;
        applyMerged(a, merged, wasClean && remoteBg ? { ...sharedAppState(a.getAppState()), ...remoteBg } : undefined);
        if (wasClean) {
          // чужая сцена — уже на сервере: обратно её не отправляем (кадры анимации — с той же ревизией, версия сцены та же)
          const all = trueScene(a);
          savedSceneVersion.current = getSceneVersion(all);
          savedBg.current = JSON.stringify(sharedAppState(a.getAppState()));
          savedLiveRef.current = all.filter((e) => !e.isDeleted).length;
          latestRef.current = { elements: all, appState: sharedAppState(a.getAppState()) };
        }
        const keys = merged.filter((e) => e.type === "image" && !e.isDeleted && e.fileId).map((e) => (e as { fileId: string }).fileId);
        void loadFiles(a, keys);
      } catch {
        /* сеть: попробуем на следующем опросе */
      } finally {
        pulling.current = false;
      }
    },
    [applyMerged, canvasId, loadFiles, trueScene],
  );

  // Цикл кадров (requestAnimationFrame): анимации чужих объектов и сглаженные указатели соавторов.
  // Работает только пока есть что анимировать; одна updateScene на кадр, captureUpdate NEVER (не в историю, не в сохранение).
  useEffect(() => {
    if (!api) return;
    let raf: number | null = null;
    const frame = () => {
      raf = null;
      if (unmountedRef.current) return;
      const now = performance.now();
      let more = false;
      let elements: ExcalidrawElement[] | undefined;
      const anims = animsRef.current;
      if (anims.size) {
        const els = api.getSceneElementsIncludingDeleted();
        const present = new Set<string>();
        elements = els.map((e) => {
          const an = anims.get(e.id);
          if (!an) return e;
          present.add(e.id);
          // объект изменили после начала анимации (сам пользователь или новое слияние) — не трогаем
          if (e.version !== an.target.version || e.versionNonce !== an.target.versionNonce || e.isDeleted) {
            anims.delete(e.id);
            return e;
          }
          const f = frameElement(an, now);
          if (f.done) anims.delete(e.id);
          else more = true;
          return f.el;
        });
        for (const id of [...anims.keys()]) if (!present.has(id)) anims.delete(id);
      }
      let collaborators: Map<string, unknown> | undefined;
      let moving = false;
      for (const [id, s] of smoothersRef.current) if (peerMetaRef.current.get(id)?.hasPointer && s.moving(now)) moving = true;
      if (moving || metaDirtyRef.current) {
        metaDirtyRef.current = false;
        collaborators = new Map();
        for (const [id, m] of peerMetaRef.current) {
          const s = smoothersRef.current.get(id);
          const pt = s && m.hasPointer ? s.sample(now) : null;
          collaborators.set(id, { ...m.collab, pointer: pt ? { x: pt.x, y: pt.y, tool: m.tool, renderCursor: false } : undefined });
        }
        if (moving) more = true;
      }
      {
        const st = api.getAppState();
        const ov: OverlayCursor[] = [];
        for (const [id, m] of peerMetaRef.current) {
          const sm = smoothersRef.current.get(id);
          const ptt = sm && m.hasPointer ? sm.sample(now) : null;
          if (!ptt) continue;
          const raw = m.collab.color as { background?: string } | string | undefined;
          const color = typeof raw === "object" && raw?.background ? raw.background : String(raw || "#208139");
          const vp = sceneToViewport(ptt, st);
          ov.push({ id, name: String(m.collab.username || "Участник"), color, x: vp.x, y: vp.y });
        }
        const ok = ov.map((c) => `${c.id}:${Math.round(c.x)}:${Math.round(c.y)}:${c.color}`).join("|");
        if (ok !== lastOverlayKeyRef.current) {
          lastOverlayKeyRef.current = ok;
          setRemoteCursors(ov);
        }
      }
      if (elements || collaborators) {
        api.updateScene({
          ...(elements ? { elements } : {}),
          ...(collaborators ? { collaborators: collaborators as never } : {}),
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      }
      if (more) raf = requestAnimationFrame(frame);
    };
    kickLoopRef.current = () => {
      if (raf == null && !unmountedRef.current) raf = requestAnimationFrame(frame);
    };
    return () => {
      if (raf != null) cancelAnimationFrame(raf);
      kickLoopRef.current = () => {};
    };
  }, [api]);

  useEffect(() => {
    if (!api) return;
    let stopped = false;
    let t: ReturnType<typeof setTimeout> | null = null;
    let lastPeersKey = "";
    let busy = false;
    let dueAt = 0;
    let lastSendAt = 0;
    let lastPeerMoveAt = 0;
    const prevPointers = new Map<string, string>();
    const tabId = `t${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`; // вкладка (на время эффекта)
    const arm = (ms: number) => {
      if (t) clearTimeout(t);
      dueAt = Date.now() + ms;
      t = setTimeout(() => void tick(), ms);
    };
    const tick = async () => {
      if (stopped) return;
      busy = true;
      lastSendAt = Date.now();
      let next = peersCountRef.current > 0 ? LIVE_POLL_PEERS_MS : LIVE_POLL_ALONE_MS;
      if (document.visibilityState === "hidden") next = LIVE_POLL_HIDDEN_MS;
      try {
        const st = api.getAppState();
        const selected = Object.keys(st.selectedElementIds).filter((k) => st.selectedElementIds[k]).slice(0, 200);
        const res = await fetch(`/api/canvas/${canvasId}/live`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({
            tab: tabId,
            pointer: pointerRef.current,
            button: buttonRef.current,
            selected,
            editing: dirtyRef.current,
            viewport: boardViewportCenter(st),
            following: followingRef.current,
          }),
        });
        if (res.ok) {
          const j = (await res.json().catch(() => ({}))) as { version?: number; peers?: LivePeerDto[]; commentsRev?: number };
          if (typeof j.commentsRev === "number") setCommentsRev((prev) => (prev === j.commentsRev ? prev : j.commentsRev));
          const list = Array.isArray(j.peers) ? j.peers : [];
          peersCountRef.current = list.length;
          if (!stopped) {
            // указатели — в сглаживатель (кадры рисует цикл rAF), остальное (кто, цвет, выделение) — по изменению
            const now = performance.now();
            const zoom = api.getAppState().zoom?.value ?? 1;
            const ids = new Set<string>();
            for (const p of list) {
              ids.add(p.id);
              if (p.pointer) {
                let s = smoothersRef.current.get(p.id);
                if (!s) smoothersRef.current.set(p.id, (s = new PointerSmoother()));
                s.push(p.pointer.x, p.pointer.y, now, zoom);
                const pk = `${p.pointer.x},${p.pointer.y}`;
                if (prevPointers.has(p.id) && prevPointers.get(p.id) !== pk) lastPeerMoveAt = Date.now();
                prevPointers.set(p.id, pk);
              }
            }
            for (const id of [...smoothersRef.current.keys()]) if (!ids.has(id)) smoothersRef.current.delete(id);
            for (const id of [...prevPointers.keys()]) if (!ids.has(id)) prevPointers.delete(id);
            // «следовать за»: вьюпорт лидера (первая его вкладка с вьюпортом) — сразу в свой холст
            const fid = followingRef.current;
            if (fid) {
              const lead = list.find((p) => p.userId === fid && p.viewport);
              if (!lead) {
                setFollowing(null);
                setNotice("Соавтор вышел из файла — следование выключено");
              } else if (lead.viewport) {
                const app = api.getAppState();
                const t = boardScrollFor(lead.viewport, { width: app.width, height: app.height });
                if (Math.abs(t.scrollX - app.scrollX) > 0.5 || Math.abs(t.scrollY - app.scrollY) > 0.5 || Math.abs(t.zoom - app.zoom.value) > 0.001) {
                  api.updateScene({
                    appState: { scrollX: t.scrollX, scrollY: t.scrollY, zoom: { value: t.zoom as never } },
                    captureUpdate: CaptureUpdateAction.NEVER,
                  });
                }
              }
            }
            const key = JSON.stringify(list.map((p) => [p.id, p.name, p.button, p.selected, p.editing, !!p.pointer, p.pointer?.tool, p.following, p.avatar]));
            if (key !== lastPeersKey) {
              lastPeersKey = key;
              setPeers(list);
              const meta = new Map<string, { collab: Record<string, unknown>; tool: "pointer" | "laser"; hasPointer: boolean }>();
              for (const p of list) {
                const color = peerColor(p.userId);
                meta.set(p.id, {
                  collab: {
                    id: p.userId,
                    username: shortName(p.name),
                    color: { background: color, stroke: color },
                    button: p.button,
                    selectedElementIds: Object.fromEntries(p.selected.map((id) => [id, true])),
                  },
                  tool: p.pointer?.tool === "laser" ? "laser" : "pointer",
                  hasPointer: !!p.pointer,
                });
              }
              peerMetaRef.current = meta;
              metaDirtyRef.current = true;
            }
            kickLoopRef.current();
          }
          if (list.length && document.visibilityState !== "hidden") {
            const n = Date.now();
            if (n - lastOwnMoveRef.current < LIVE_FAST_HOLD_MS || n - lastPeerMoveAt < LIVE_FAST_HOLD_MS) next = LIVE_POLL_FAST_MS;
          }
          if (typeof j.version === "number" && j.version > versionRef.current) void pullRemote(api, j.version);
        } else if (res.status === 401 || res.status === 403 || res.status === 404) {
          next = 15_000; // доступ отозван / сессия кончилась — редко и без шума
        }
      } catch {
        next = Math.max(next, 2000);
      }
      busy = false;
      if (!stopped) arm(next);
    };
    arm(200);
    // своя мышь двинулась при соавторах — следующий POST /live не позже чем через LIVE_POLL_FAST_MS после прошлого
    liveKickRef.current = () => {
      if (stopped || busy || peersCountRef.current === 0 || document.visibilityState === "hidden") return;
      const want = lastSendAt + LIVE_POLL_FAST_MS;
      if (dueAt > want + 10) arm(Math.max(0, want - Date.now()));
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible" || stopped) return;
      arm(30);
    };
    const leave = () => {
      try {
        navigator.sendBeacon(`/api/canvas/${canvasId}/live`, new Blob([JSON.stringify({ tab: tabId, leave: true })], { type: "application/json" }));
      } catch {
        /* необязательно: запись сама пропадёт через 6 с */
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", leave);
    return () => {
      stopped = true;
      liveKickRef.current = () => {};
      if (t) clearTimeout(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [api, canvasId, pullRemote]);

  const onPointerUpdate = useCallback(
    (payload: { pointer: { x: number; y: number; tool: "pointer" | "laser" }; button: "down" | "up" }) => {
      pointerRef.current = { x: payload.pointer.x, y: payload.pointer.y, tool: payload.pointer.tool === "laser" ? "laser" : "pointer" };
      buttonRef.current = payload.button;
      lastOwnMoveRef.current = Date.now();
      liveKickRef.current();
    },
    [],
  );

  // Старт: картинки + «точка сохранения».
  // Один раз на экземпляр редактора: эффект зависит от loadFiles, а тот меняется при каждом обновлении списка ассетов
  // (вставка картинки → ассет учтён → новый loadFiles). Раньше повтор эффекта сбрасывал «точку сохранения» на
  // текущую сцену — несохранённая правка (вторая вставка той же картинки) считалась сохранённой и на сервер не уходила.
  const initApiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  useEffect(() => {
    if (!api || initApiRef.current === api) return;
    initApiRef.current = api;
    savedSceneVersion.current = getSceneVersion(api.getSceneElementsIncludingDeleted());
    savedBg.current = JSON.stringify(sharedAppState(api.getAppState()));
    // Сцена из initialData попадает в API позже колбэка excalidrawAPI — ключи берём из исходного документа.
    const keys = props.initialDoc.elements
      .filter((e) => e.type === "image" && !e.isDeleted && typeof e.fileId === "string")
      .map((e) => e.fileId as string);
    void loadFiles(api, keys);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, loadFiles]);

  // Закрытие вкладки: sendBeacon (если сцена не сохранена).
  useEffect(() => {
    if (!api || !canEdit) return;
    const onHide = () => {
      if (!dirtyRef.current) return;
      const made = makeBody(api);
      if (!made || made.suspicious) return;
      const blob = new Blob([JSON.stringify(made.body)], { type: "application/json" });
      navigator.sendBeacon(`/api/canvas/${canvasId}/doc${made.clear ? "?clear=1" : ""}`, blob);
    };
    const onBefore = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        onHide();
        e.preventDefault();
      }
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("beforeunload", onBefore);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("beforeunload", onBefore);
    };
  }, [api, canEdit, canvasId, makeBody]);

  // Уход со страницы внутри приложения («← Холст», меню): отменить debounce и один раз сохранить
  // ПОСЛЕДНЮЮ НАСТОЯЩУЮ сцену из latestRef (страница жива, обычный fetch с keepalive доходит).
  // Если в этот момент идёт PUT — ждём его и отправляем с новой baseVersion; на 409 — слияние и повтор.
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (!canEdit || !dirtyRef.current) return;
      const snap = latestRef.current;
      if (!snap) return;
      const finalSave = async () => {
        const made = makeBody(null);
        if (!made || made.suspicious) return;
        if (made.sceneVersion === savedSceneVersion.current && made.bg === savedBg.current) return;
        const send = async (baseVersion: number, elements: unknown[]) => {
          const text = JSON.stringify({ baseVersion, doc: { elements, appState: made.body.doc.appState } });
          return fetch(`/api/canvas/${canvasId}/doc${made.clear ? "?clear=1" : ""}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: text,
            keepalive: text.length < 60_000,
          });
        };
        try {
          const res = await send(versionRef.current, made.body.doc.elements as unknown[]);
          if (res.status === 409) {
            const json = (await res.json().catch(() => ({}))) as { version?: number; doc?: CanvasDoc };
            if (json.doc && typeof json.version === "number") {
              const merged = mergeElements(made.body.doc.elements as unknown as SceneElement[], json.doc.elements);
              await send(json.version, merged);
            }
          }
        } catch {
          /* сеть пропала — последняя сохранённая сцена на сервере остаётся как есть */
        }
      };
      void (inFlightP.current ?? Promise.resolve()).then(finalSave);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Волна 1, п.3: последняя рамка выделения (Excalidraw стирает selectionElement на отпускании).
  const marqueeRef = useRef<MarqueeBox | null>(null);
  // волна 2 п.2: Ctrl/⌘ при отпускании рамки — «только целиком» (родное поведение Excalidraw, не дополняем)
  const containModRef = useRef(false);
  useEffect(() => {
    const up = (e: PointerEvent) => {
      containModRef.current = e.ctrlKey || e.metaKey;
    };
    window.addEventListener("pointerup", up, true);
    return () => window.removeEventListener("pointerup", up, true);
  }, []);
  const onPointerUp = useCallback(() => {
    const box = marqueeRef.current;
    marqueeRef.current = null;
    if (!box || !api || !canEdit || containModRef.current) return;
    if (Math.abs(box.width) < 2 && Math.abs(box.height) < 2) return;
    // Excalidraw дописывает своё выделение (только целиком попавшее) в том же обработчике — дополняем после него.
    requestAnimationFrame(() => {
      const st = api.getAppState();
      const next = moodboardMarqueeSelection({
        elements: api.getSceneElements().map(toMarqueeElement),
        box,
        selectedIds: st.selectedElementIds,
        editingGroupId: st.editingGroupId,
      });
      if (!next) return;
      const same =
        Object.keys(next.selectedElementIds).length === Object.keys(st.selectedElementIds).filter((k) => st.selectedElementIds[k]).length &&
        Object.keys(next.selectedElementIds).every((k) => st.selectedElementIds[k]);
      if (same) return;
      api.updateScene({
        appState: { selectedElementIds: next.selectedElementIds, selectedGroupIds: { ...st.selectedGroupIds, ...next.selectedGroupIds } },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    });
  }, [api, canEdit]);

  // Волна 3b, п.5: короткий клик внутри прозрачной фигуры или по пустому месту секции, если Excalidraw
  // ничего не выделил, — выделяем её (как FigJam). Только инструмент «Выбор», только по самому холсту.
  const clickDownRef = useRef<{ x: number; y: number; button: number; shift: boolean; mod: boolean; alt: boolean; before: Record<string, boolean> } | null>(null);
  const placingRef = useRef(false);
  useEffect(() => {
    placingRef.current = comments.placing;
  }, [comments.placing]);
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !api || !canEdit) return;
    const down = (e: PointerEvent) => {
      clickDownRef.current = null;
      if (placingRef.current || (e.target as HTMLElement | null)?.tagName !== "CANVAS") return;
      if ((api.getAppState().activeTool?.type ?? "selection") !== "selection") return;
      clickDownRef.current = { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey, mod: e.ctrlKey || e.metaKey, alt: e.altKey, before: { ...api.getAppState().selectedElementIds } };
    };
    const up = (e: PointerEvent) => {
      const d = clickDownRef.current;
      clickDownRef.current = null;
      if (!d) return;
      const at = { clientX: e.clientX, clientY: e.clientY };
      // Волна 4: Shift+клик внутри прозрачной фигуры/секции добавляет её к выделению (нужно для «Соединить»).
      if (isShiftClick(d, { x: e.clientX, y: e.clientY })) {
        requestAnimationFrame(() => {
          const st = api.getAppState();
          if (st.editingTextElement || (st.activeTool?.type ?? "selection") !== "selection") return;
          const p = viewportCoordsToSceneCoords(at, st);
          const pick = clickSelectFallback(api.getSceneElements() as unknown as ClickElement[], p, st.editingGroupId);
          const add = shiftClickAdd(d.before, st.selectedElementIds, pick);
          if (!add) return;
          api.updateScene({ appState: { selectedElementIds: add.selectedElementIds, selectedGroupIds: { ...st.selectedGroupIds, ...add.selectedGroupIds } }, captureUpdate: CaptureUpdateAction.NEVER });
        });
        return;
      }
      if (!isPlainClick(d, { x: e.clientX, y: e.clientY })) return;
      // Excalidraw выставляет выделение в своём pointerup — смотрим после него.
      requestAnimationFrame(() => {
        const st = api.getAppState();
        if (st.editingTextElement || (st.activeTool?.type ?? "selection") !== "selection") return;
        if (Object.keys(st.selectedElementIds).some((k) => st.selectedElementIds[k])) return;
        const p = viewportCoordsToSceneCoords(at, st);
        const pick = clickSelectFallback(api.getSceneElements() as unknown as ClickElement[], p, st.editingGroupId);
        if (!pick) return;
        api.updateScene({ appState: { selectedElementIds: pick.selectedElementIds, selectedGroupIds: pick.selectedGroupIds }, captureUpdate: CaptureUpdateAction.NEVER });
      });
    };
    host.addEventListener("pointerdown", down, { capture: true });
    window.addEventListener("pointerup", up, true);
    return () => {
      host.removeEventListener("pointerdown", down, { capture: true } as never);
      window.removeEventListener("pointerup", up, true);
    };
  }, [api, canEdit]);

  // ---------- волна 4, п.59: цветные секции ----------
  // Фон секции — производный от неё (planSectionSync): правим его вне истории (NEVER), уже после кадра Excalidraw.
  // Пока идут кадры анимации соавтора — не пишем (иначе промежуточная позиция уйдёт в сохранение).
  const sectionRafRef = useRef<number | null>(null);
  const sectionSvRef = useRef(-1);
  const sectionSyncRef = useRef<() => void>(() => {});
  useEffect(() => {
    sectionSyncRef.current = () => {
      if (!SECTIONS_ENABLED || !api || !canEdit || sectionRafRef.current != null) return;
      sectionRafRef.current = requestAnimationFrame(() => {
        sectionRafRef.current = null;
        if (unmountedRef.current || animsRef.current.size) return;
        const st = api.getAppState();
        const skip = new Set<string>();
        if (st.newElement) skip.add(st.newElement.id);
        const next = planSectionSync(
          api.getSceneElementsIncludingDeleted() as unknown as SectionElement[],
          (frame, color) =>
            convertToExcalidrawElements([
              {
                type: "rectangle",
                x: frame.x,
                y: frame.y,
                width: frame.width,
                height: frame.height,
                backgroundColor: color,
                strokeColor: "transparent",
                fillStyle: "solid",
                strokeWidth: 1,
                roughness: 0,
                opacity: 100,
                locked: true,
              },
            ] as never)[0] as unknown as SectionElement,
          { skip },
        );
        if (!next) return;
        api.updateScene({ elements: next as unknown as OrderedExcalidrawElement[], captureUpdate: CaptureUpdateAction.NEVER });
      });
    };
  });
  useEffect(
    () => () => {
      if (sectionRafRef.current != null) cancelAnimationFrame(sectionRafRef.current);
    },
    [],
  );

  // Волна 4, п.58: двойной клик по связи без подписи — выделить её и начать подпись (Enter), как в FigJam.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !api || !canEdit || !CONNECTORS_ENABLED) return;
    const dbl = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.tagName !== "CANVAS") return;
      const st = api.getAppState();
      if (st.editingTextElement || (st.activeTool?.type ?? "selection") !== "selection") return;
      const p = viewportCoordsToSceneCoords(e, st);
      const id = arrowForLabel(api.getSceneElements() as unknown as ConnectEl[], p, 10 / st.zoom.value);
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      api.updateScene({ appState: { selectedElementIds: { [id]: true } }, captureUpdate: CaptureUpdateAction.NEVER });
      requestAnimationFrame(() => {
        const root = host.querySelector<HTMLElement>(".excalidraw");
        root?.focus?.({ preventScroll: true });
        root?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
      });
    };
    host.addEventListener("dblclick", dbl, { capture: true });
    return () => host.removeEventListener("dblclick", dbl, { capture: true } as never);
  }, [api, canEdit]);

  const onChange = useCallback(
    (elements: readonly OrderedExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
      // Волна 4, п.59: новая секция (рисуется прямо сейчас) — цвет по умолчанию и имя «Секция N».
      // Пишем в тот же объект, что тянет Excalidraw, — так создание с цветом ляжет в историю одним шагом.
      const ne = appState.newElement as unknown as SectionElement | null;
      if (SECTIONS_ENABLED && canEdit && ne && ne.type === "frame") {
        const patch = newSectionPatch(ne, elements as unknown as SectionElement[]);
        if (patch) Object.assign(ne as object, { customData: patch.customData, name: patch.name });
      }
      if (!unmountedRef.current) latestRef.current = { elements, appState: sharedAppState(appState) };
      const se = appState.selectionElement;
      if (se && (appState.activeTool?.type ?? "selection") === "selection") marqueeRef.current = { x: se.x, y: se.y, width: se.width, height: se.height };
      const ids = Object.keys(appState.selectedElementIds).filter((k) => appState.selectedElementIds[k]);
      setSelected((prev) => (prev.length === ids.length && prev.every((x, i) => x === ids[i]) ? prev : ids));
      const at = appState.activeTool?.type ?? "selection";
      setActiveTool((prev) => (prev === at ? prev : at));
      const sv = getSceneVersion(elements);
      if (SECTIONS_ENABLED && sv !== sectionSvRef.current) {
        sectionSvRef.current = sv;
        sectionSyncRef.current();
      }
      // Перерисовка бейджей/слоёв — только при реальном изменении вида или сцены (иначе цикл рендеров).
      const key = `${appState.scrollX}|${appState.scrollY}|${appState.zoom.value}|${appState.width}|${appState.height}|${appState.offsetLeft}|${appState.offsetTop}|${sv}`;
      if (key !== viewKey.current && rafRef.current == null) {
        viewKey.current = key;
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          setView((v) => v + 1);
        });
      }
      if (!canEdit) return;
      uploadForeignFiles(files);
      const bg = JSON.stringify(sharedAppState(appState));
      if (sv === savedSceneVersion.current && bg === savedBg.current) return;
      const seen = `${sv}|${bg}`;
      if (seen === seenKey.current) return; // то же несохранённое изменение — debounce не сбрасываем
      seenKey.current = seen;
      if (!dirtyRef.current) {
        dirtyRef.current = true;
        setSaveState("dirty");
      }
      schedule();
    },
    [canEdit, schedule, uploadForeignFiles],
  );

  // ---------- комментарии (п.6, общий стек с дизайном) ----------
  const boardEls = useCallback((): readonly BoardEl[] => (api ? (api.getSceneElements() as unknown as readonly BoardEl[]) : []), [api]);
  const anchors = useMemo<PinAnchors>(() => {
    void view;
    return {
      pin: (c) => boardPinPoint(boardEls(), c),
      hit: (p) => boardHit(boardEls(), p),
      offset: (id, p) => boardOffset(boardEls(), id, p),
      describe: (id) => boardDescribe(boardEls(), id),
      visible: () => true,
      pageId: null,
    };
  }, [boardEls, view]);
  const pinView = useMemo(() => {
    void view;
    return api ? boardView(api.getAppState()) : { x: 0, y: 0, scale: 1 };
  }, [api, view]);

  // Панель «Комментарии» = боковая панель мудборда (вкладка); ?comment=<id> из колокольчика открывает её.
  const commentsOpen = comments.open;
  const setCommentsOpen = comments.setOpen;
  useEffect(() => {
    if (commentsOpen) setSide("comments");
  }, [commentsOpen]);
  useEffect(() => {
    setCommentsOpen(side === "comments");
  }, [side, setCommentsOpen]);

  function jumpToThread(t: Thread) {
    if (!api) return;
    const el = boardFind(boardEls(), t.root.nodeId);
    if (el) {
      api.updateScene({ appState: { selectedElementIds: { [el.id]: true } }, captureUpdate: CaptureUpdateAction.NEVER });
      api.scrollToContent(el as never, { fitToContent: false, animate: true });
      return;
    }
    const p = boardPinPoint(boardEls(), t.root);
    const app = api.getAppState();
    const sc = boardScrollFor({ cx: p.x, cy: p.y, zoom: app.zoom.value }, { width: app.width, height: app.height });
    api.updateScene({ appState: { scrollX: sc.scrollX, scrollY: sc.scrollY }, captureUpdate: CaptureUpdateAction.NEVER });
  }

  // ---------- «следовать за» (п.5) ----------
  const stopFollowing = useCallback(() => setFollowing(null), []);
  useEffect(() => {
    if (!following) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") stopFollowing();
    };
    // любое своё действие на холсте (клик, колесо, тач) — выход из режима
    const host = document.querySelector<HTMLElement>(".vd-canvas-host");
    const onAct = () => stopFollowing();
    window.addEventListener("keydown", onKey);
    host?.addEventListener("pointerdown", onAct, { capture: true });
    host?.addEventListener("wheel", onAct, { capture: true, passive: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      host?.removeEventListener("pointerdown", onAct, { capture: true } as never);
      host?.removeEventListener("wheel", onAct, { capture: true } as never);
    };
  }, [following, stopFollowing]);
  const uniquePeers = useMemo(() => [...new Map(peers.map((p) => [p.userId, p])).values()], [peers]);
  const leader = following ? uniquePeers.find((p) => p.userId === following) ?? null : null;
  const watchers = uniquePeers.filter((p) => p.following === props.meId);

  // BUG-03: после кнопок нашего тулбара фокус возвращается в холст (handleKeyboardGlobally=false —
  // иначе Delete, Ctrl+Z и буквы инструментов уходят в кнопку).
  function focusCanvas() {
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(".vd-canvas-host .excalidraw");
      if (!el) return;
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
    });
  }

  // ---------- стикеры и текст ----------
  // Видимый центр: слева холст перекрыт панелью свойств Excalidraw (~260 px), её не считаем.
  function viewportCenter() {
    const app = api!.getAppState();
    const leftPanel = app.width > 800 ? 260 : 0;
    return viewportCoordsToSceneCoords(
      { clientX: app.offsetLeft + leftPanel + (app.width - leftPanel) / 2, clientY: app.offsetTop + app.height / 2 },
      app,
    );
  }

  const STICKY_BGS = new Set(STICKY_COLORS.map((c) => c.bg));
  /** Выделенные стикеры (наш прямоугольник с заливкой цвета палитры) или стикеры, чей текст выделен. */
  function selectedStickies() {
    if (!api) return [];
    const app = api.getAppState();
    const all = api.getSceneElements();
    const ids = new Set(Object.keys(app.selectedElementIds).filter((k) => app.selectedElementIds[k]));
    for (const e of all) if (ids.has(e.id) && e.type === "text" && e.containerId) ids.add(e.containerId);
    return all.filter((e) => ids.has(e.id) && e.type === "rectangle" && e.fillStyle === "solid" && STICKY_BGS.has(e.backgroundColor));
  }

  function onStickyColor(bg: string) {
    if (!api || !canEdit) return;
    const targets = new Set(selectedStickies().map((e) => e.id));
    if (!targets.size) return addSticky(bg);
    // Цвет при выделенном стикере — перекрасить его, а не создавать новый.
    api.updateScene({
      elements: api.getSceneElementsIncludingDeleted().map((e) =>
        targets.has(e.id)
          ? ({ ...e, backgroundColor: bg, strokeColor: bg, version: e.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() } as typeof e)
          : e,
      ),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    focusCanvas();
  }

  // ---------- волна 5, п.52: вставить шаблон в центр экрана (один шаг undo), выделить и показать ----------
  function insertTemplate(tpl: CanvasTemplate) {
    if (!api || !canEdit) return;
    const all = api.getSceneElementsIncludingDeleted();
    let top: string | null = null;
    for (const e of all) if (e.index && (!top || e.index > top)) top = e.index;
    const { dx, dy } = centeredOrigin(tpl, viewportCenter());
    const els = restoreElements(buildBoardElements(tpl, { dx, dy, afterIndex: top }) as unknown as ExcalidrawElement[], null);
    const pick: Record<string, true> = {};
    for (const e of els) if (!e.frameId && !(e.type === "text" && (e as { containerId?: string | null }).containerId)) pick[e.id] = true;
    api.updateScene({
      elements: [...all, ...els] as OrderedExcalidrawElement[],
      appState: { selectedElementIds: pick },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    api.scrollToContent(els, { fitToViewport: true, viewportZoomFactor: 0.9, animate: true });
    setTplOpen(false);
    focusCanvas();
  }

  function addSticky(bg: string, at?: { x: number; y: number; width: number; height: number }) {
    if (!api || !canEdit) return;
    const c = viewportCenter();
    // Первый — ровно в видимом центре, следующие — рядом (вправо/влево), потом новый ряд.
    // at — волна 3b, п.56: Tab / Ctrl+Enter ставит следующий стикер рядом с выделенным.
    const STEP = [0, 1, -1, 2];
    const n = stickyCount.current;
    const els = convertToExcalidrawElements([
      {
        type: "rectangle",
        x: at ? at.x : c.x - 110 + STEP[n % 4] * 240,
        y: at ? at.y : c.y - 90 + Math.floor(n / 4) * 200,
        width: at ? at.width : 220,
        height: at ? at.height : 180,
        backgroundColor: bg,
        strokeColor: bg,
        fillStyle: "solid",
        strokeWidth: 1,
        roughness: 0,
        roundness: { type: 3 },
        label: { text: "Заметка", fontSize: 20, fontFamily: FONT_FAMILY.Nunito, strokeColor: "#1e1e1e" },
      },
    ] as never);
    if (!at) stickyCount.current += 1;
    api.updateScene({
      elements: [...api.getSceneElementsIncludingDeleted(), ...els],
      appState: { selectedElementIds: { [els[0].id]: true } },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    focusCanvas();
  }

  // ---------- волна 4: цвет секции (п.59) и «Соединить» (п.58) ----------
  function selectedIdsNow() {
    const st = api!.getAppState();
    return Object.keys(st.selectedElementIds).filter((k) => st.selectedElementIds[k]);
  }

  function onSectionColor(color: string | null) {
    if (!api || !canEdit) return;
    const sec = selectedSection(api.getSceneElements() as unknown as SectionElement[], selectedIdsNow());
    if (!sec) return;
    api.updateScene({
      elements: api.getSceneElementsIncludingDeleted().map((e) => (e.id === sec.id ? (withSectionColor(e as unknown as SectionElement, color) as unknown as typeof e) : e)),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    focusCanvas();
  }

  function connectPlanNow() {
    if (!api) return null;
    const byId = new Map(api.getSceneElements().map((e) => [e.id, e]));
    const sel = selectedIdsNow().map((id) => byId.get(id)).filter(Boolean) as unknown as ConnectEl[];
    return planConnect(sel);
  }

  function connectSelected() {
    if (!api || !canEdit) return;
    const plan = connectPlanNow();
    if (!plan) {
      setNotice("Соединить: выделите ровно два объекта — фигуры, стикеры, текст, фото или секции.");
      return;
    }
    const st = api.getAppState();
    const [base] = convertToExcalidrawElements([
      { type: "arrow", x: plan.arrow.x, y: plan.arrow.y, strokeColor: st.currentItemStrokeColor, strokeWidth: 2, roughness: 0 },
    ] as never);
    const arrow = { ...base, ...plan.arrow, frameId: null } as unknown as ExcalidrawElement;
    const next = api
      .getSceneElementsIncludingDeleted()
      .map((e) => (e.id === plan.from.id || e.id === plan.to.id ? (withBoundArrow(e as unknown as ConnectEl, arrow.id) as unknown as typeof e) : e));
    api.updateScene({
      elements: [...next, arrow] as OrderedExcalidrawElement[],
      appState: { selectedElementIds: { [arrow.id]: true } },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    focusCanvas();
  }

  // ---------- горячие клавиши FigJam (волна 3b: п.56, 57, 62) ----------
  // Перехват в фазе capture на .vd-canvas-host — раньше Excalidraw (handleKeyboardGlobally=false,
  // клавиши работают, только когда фокус в холсте). Старые клавиши Excalidraw остаются синонимами.
  const hotkeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  // Обработчик обновляется после каждого рендера (свежие api/canEdit/стикеры), слушатель — один.
  useEffect(() => {
    hotkeyRef.current = (e: KeyboardEvent) => {
      if (!api) return;
      const app = api.getAppState();
      const stickies = selectedStickies();
      const action = moodboardHotkey(e, {
        canEdit,
        editingText: !!app.editingTextElement,
        inField: isFieldTarget(e.target as HTMLElement | null),
        stickySelected: stickies.length === 1,
      });
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      if (action.kind === "sticky") return addSticky(STICKY_COLORS[0].bg);
      if (action.kind === "sticky-next") {
        const s = stickies[0];
        const others = api
          .getSceneElements()
          .filter((el) => !el.isDeleted && !(el.type === "text" && el.containerId))
          .map((el) => ({ x: el.x, y: el.y, width: el.width, height: el.height }));
        const pos = nextStickyPos({ x: s.x, y: s.y, width: s.width, height: s.height }, others);
        return addSticky(s.backgroundColor, { x: pos.x, y: pos.y, width: s.width, height: s.height });
      }
      if (action.tool === "freedraw") {
        const st = markerStyle(action.preset ?? "marker", {
          strokeColor: app.currentItemStrokeColor,
          strokeWidth: app.currentItemStrokeWidth,
          opacity: app.currentItemOpacity,
        });
        api.updateScene({
          appState: { currentItemStrokeColor: st.strokeColor, currentItemStrokeWidth: st.strokeWidth, currentItemOpacity: st.opacity },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      }
      api.setActiveTool({ type: action.tool } as never);
    };
  });
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onKey = (e: KeyboardEvent) => hotkeyRef.current(e);
    host.addEventListener("keydown", onKey, { capture: true });
    return () => host.removeEventListener("keydown", onKey, { capture: true } as never);
  }, [api]);

  function headingPreset() {
    if (!api || !canEdit) return;
    // В Excalidraw нет начертания «жирный»: пресет = шрифт Nunito, размер 36 для следующего текста.
    api.updateScene({
      appState: { currentItemFontFamily: FONT_FAMILY.Nunito, currentItemFontSize: 36, currentItemStrokeColor: "#1e1e1e" },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    api.setActiveTool({ type: "text" });
    focusCanvas();
    setNotice("Заголовок: щёлкните по холсту и печатайте (Nunito, 36). Настоящего «жирного» в Excalidraw нет.");
  }

  // ---------- экспорт ----------
  function exportSet() {
    const a = api!;
    const all = a.getSceneElements();
    const app = a.getAppState();
    const ids = new Set(Object.keys(app.selectedElementIds).filter((k) => app.selectedElementIds[k]));
    const frame = ids.size === 1 ? all.find((e) => ids.has(e.id) && (e.type === "frame" || e.type === "magicframe")) : undefined;
    if (frame) return { elements: all, frame, label: "рамка" };
    if (ids.size) {
      const withBound = all.filter((e) => ids.has(e.id) || (e.type === "text" && e.containerId && ids.has(e.containerId)));
      return { elements: withBound, frame: undefined, label: "выделение" };
    }
    return { elements: all, frame: undefined, label: "весь холст" };
  }

  async function exportPng(scale: number) {
    if (!api) return;
    const { elements, frame } = exportSet();
    const blob = await exportToBlob({
      elements,
      appState: { ...api.getAppState(), exportBackground: true, exportScale: scale, exportWithDarkMode: false },
      files: api.getFiles(),
      exportingFrame: frame ?? null,
      exportPadding: 16,
      mimeType: "image/png",
      // BUG-02: exportToBlob не читает appState.exportScale — масштаб задаём через getDimensions.
      getDimensions: (width: number, height: number) => ({ width: width * scale, height: height * scale, scale }),
    });
    download(blob, `${props.title || "moodboard"}${scale > 1 ? `@${scale}x` : ""}.png`);
    setExportOpen(false);
    focusCanvas();
  }

  async function exportSvgFile() {
    if (!api) return;
    const { elements, frame } = exportSet();
    const svg = await exportToSvg({
      elements,
      appState: { ...api.getAppState(), exportBackground: true, exportWithDarkMode: false },
      files: api.getFiles(),
      exportingFrame: frame ?? null,
      exportPadding: 16,
    });
    download(new Blob([svg.outerHTML], { type: "image/svg+xml" }), `${props.title || "moodboard"}.svg`);
    setExportOpen(false);
  }

  async function exportPdf() {
    if (!api) return;
    const { elements, frame } = exportSet();
    setNotice("Готовлю PDF…");
    const png = await exportToBlob({
      elements,
      appState: { ...api.getAppState(), exportBackground: true, exportScale: 2, exportWithDarkMode: false },
      files: api.getFiles(),
      exportingFrame: frame ?? null,
      exportPadding: 16,
      maxWidthOrHeight: 4000,
      mimeType: "image/png",
    });
    const res = await fetch(`/api/canvas/${canvasId}/export/pdf`, { method: "POST", body: png, headers: { "Content-Type": "image/png" } });
    if (!res.ok) return setNotice("PDF не получился");
    download(await res.blob(), `${props.title || "moodboard"}.pdf`);
    setNotice("");
    setExportOpen(false);
  }

  async function saveVersion() {
    const label = prompt("Название версии", `Версия ${fmtOmsk(new Date())}`);
    if (label === null) return;
    await flush();
    const res = await fetch(`/api/canvas/${canvasId}/versions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label }),
    });
    setNotice(res.ok ? `Версия «${label}» сохранена` : "Версия не сохранилась");
  }

  const selectedImageKey = useMemo(() => {
    if (!api || selected.length !== 1) return null;
    const el = api.getSceneElements().find((e) => e.id === selected[0]);
    return el && el.type === "image" && el.fileId ? el.fileId : null;
  }, [api, selected]);

  const moodboardVideo = (() => {
    if (!api || !selectedImageKey || selected.length !== 1) return null;
    const meta = canvasAssets.get(selectedImageKey);
    if (!isVideoAssetMeta(meta)) return null;
    const el = api.getSceneElements().find((e) => e.id === selected[0]);
    if (!el || el.type !== "image") return null;
    const app = api.getAppState();
    const z = typeof app.zoom === "number" ? app.zoom : app.zoom.value;
    // view: пересчёт при скролле, зуме и перетаскивании (тик onChange).
    void view;
    const parent = hostRef.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
    return {
      elementId: el.id,
      assetKey: selectedImageKey,
      box: moodboardVideoOverlayBox(
        { x: el.x, y: el.y, width: el.width, height: el.height, angle: el.angle },
        { scrollX: app.scrollX, scrollY: app.scrollY, zoom: z },
        { left: app.offsetLeft, top: app.offsetTop },
        parent,
      ),
    };
  })();

  const moodboardGifs = (() => {
    if (!api) return [];
    void view;
    const app = api.getAppState();
    const z = typeof app.zoom === "number" ? app.zoom : app.zoom.value;
    const parent = hostRef.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
    return listMoodboardGifs(
      api.getSceneElements() as unknown as MoodboardGifEl[],
      (key) => canvasAssets.get(key),
      { scrollX: app.scrollX, scrollY: app.scrollY, zoom: z },
      { left: app.offsetLeft, top: app.offsetTop },
      parent,
    );
  })();

  const sectionSel =
    SECTIONS_ENABLED && api && selected.length === 1 ? selectedSection(api.getSceneElements() as unknown as SectionElement[], selected) : null;

  const uiOptions = useMemo(
    () => ({
      canvasActions: { loadScene: false, saveToActiveFile: false, export: false as const, toggleTheme: true, saveAsImage: true },
      tools: { image: canEdit },
    }),
    [canEdit],
  );

  const stateLabel: Record<SaveState, string> = {
    saved: "Сохранено",
    dirty: "Сохраняю…",
    saving: "Сохраняю…",
    error: "Ошибка сохранения",
    readonly: "Только просмотр",
  };

  const pickTool = (type: string) => {
    if (!api) return;
    api.setActiveTool(type === "image" ? ({ type: "image", insertOnCanvasDirectly: true } as never) : ({ type } as never));
    focusCanvas();
  };
  type JamTool = { id: string; label: string; key?: string; icon: typeof Square; edit: boolean; onClick?: () => void };
  const jam: JamTool[][] = [
    [
      { id: "selection", label: "Выбор", key: "V", icon: MousePointer2, edit: false },
      { id: "hand", label: "Рука", key: "H", icon: Hand, edit: false },
    ],
    [
      { id: "sticky", label: "Стикер", key: "S", icon: StickyNote, edit: true, onClick: () => addSticky(STICKY_COLORS[0].bg) },
      { id: "text", label: "Текст", key: "T", icon: Type, edit: true },
      { id: "heading", label: "Заголовок", icon: Heading, edit: true, onClick: headingPreset },
    ],
    [
      { id: "rectangle", label: "Фигура", key: "R", icon: Square, edit: true },
      { id: "ellipse", label: "Эллипс", key: "O", icon: Circle, edit: true },
      { id: "arrow", label: "Связь", key: "X / A", icon: ArrowUpRight, edit: true },
      { id: "freedraw", label: "Маркер", key: "M / P", icon: PenLine, edit: true },
      { id: "frame", label: "Секция", key: "Shift+S / F", icon: SquareDashed, edit: true },
    ],
    [
      { id: "image", label: "Фото", icon: ImagePlus, edit: true },
      { id: "eraser", label: "Ластик", key: "Shift+⌫ / E", icon: Eraser, edit: true },
      ...(TEMPLATES_ENABLED ? [{ id: "templates", label: "Шаблоны", icon: LayoutTemplate, edit: true, onClick: () => setTplOpen(true) }] : []),
    ],
  ];

  return (
    <div className="vd-canvas cv-root cv-full flex flex-col" data-testid="moodboard-editor" data-live-smooth="v1">
      {tplOpen && canEdit ? <TemplateGallery mode="insert" editor="board" onPick={insertTemplate} onClose={() => setTplOpen(false)} /> : null}
      <header className="vd-canvas-bar cv-topbar">
        <Link href="/canvas" className="cv-icon-btn cv-has-tip" aria-label="К списку холстов">
          <ArrowLeft />
          <span className="cv-tip cv-tip-below" style={{ left: "100%" }}>К списку холстов</span>
        </Link>
        <span className="cv-logo" aria-hidden style={{ background: "var(--cv-kind-board-bg)", color: "var(--cv-kind-board-fg)" }}>
          <StickyNote className="h-4 w-4" />
        </span>
        <nav className="cv-crumb" aria-label="Путь">
          <Link href="/canvas" className="cv-muted hidden hover:text-[color:var(--cv-text)] md:inline">
            Холст
          </Link>
          <span className="cv-sep hidden md:inline">/</span>
          <span className="min-w-0 max-w-[18rem] truncate font-semibold" title={props.title} data-testid="file-title">
            {props.title}
          </span>
        </nav>
        <span className="cv-badge">Мудборд</span>
        {props.links.departmentName ? <span className="cv-faint hidden truncate text-[length:var(--cv-fs-12)] lg:inline">{props.links.departmentName}</span> : null}
        {props.links.workBoardTaskTitle ? <span className="cv-faint hidden truncate text-[length:var(--cv-fs-12)] lg:inline">· задача: {props.links.workBoardTaskTitle}</span> : null}
        <span
          data-testid="save-state"
          className="cv-badge"
          style={saveState === "error" ? { background: "var(--cv-danger-soft)", color: "var(--cv-danger)" } : { background: "transparent", color: "var(--cv-text-3)" }}
        >
          {saveState === "saved" ? <Check className="h-3.5 w-3.5" /> : null}
          {stateLabel[saveState]}
        </span>
        {uniquePeers.length ? (
          <span
            className="cv-acc hidden items-center gap-1 md:inline-flex"
            data-testid="live-peers"
            title={`Сейчас в файле: ${uniquePeers.map((p) => p.name).join(", ")}`}
          >
            <span className="cva-stack" role="group" aria-label="Соавторы: нажмите, чтобы следовать">
              {uniquePeers.slice(0, 5).map((p) => (
                <button
                  key={p.userId}
                  type="button"
                  className={`cva-peer ${following === p.userId ? "on" : ""}`}
                  style={{ ["--peer" as string]: peerColor(p.userId) }}
                  aria-pressed={following === p.userId}
                  aria-label={following === p.userId ? `Не следовать за ${p.name}` : `Следовать за ${p.name}`}
                  title={`${p.name}${p.editing ? " · правит" : ""} — ${following === p.userId ? "не следовать" : "следовать"}`}
                  onClick={() => setFollowing((v) => (v === p.userId ? null : p.userId))}
                  data-testid="peer-avatar"
                  data-user={p.userId}
                >
                  <Avatar id={p.userId} name={p.name} src={p.avatar} size="sm" />
                </button>
              ))}
              {uniquePeers.length > 5 ? <span className="cva-av sm more">+{uniquePeers.length - 5}</span> : null}
            </span>
            {watchers.length ? (
              <span className="cva-badge" data-testid="followed-by" title={watchers.map((p) => p.name).join(", ")}>
                <Eye className="i" style={{ width: 12, height: 12 }} /> за вами следят: {watchers.length}
              </span>
            ) : null}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-1">
          {selectedImageKey ? (
            <a
              className="cv-btn cv-btn-ghost cv-btn-sm"
              href={`/api/canvas/${canvasId}/assets/${encodeURIComponent(selectedImageKey)}?original=1`}
              target="_blank"
              rel="noreferrer"
            >
              <ImageIcon className="h-4 w-4" /> Оригинал фото
            </a>
          ) : null}
          {canEdit ? (
            <button type="button" className="cv-btn cv-btn-ghost cv-btn-sm" onClick={() => void saveVersion().finally(focusCanvas)}>
              <History className="h-4 w-4" /> Версия
            </button>
          ) : null}
          <div className="relative">
            <button type="button" className={`cv-btn cv-btn-ghost cv-btn-sm ${exportOpen ? "vd-canvas-btn-on" : ""}`} aria-expanded={exportOpen} onClick={() => setExportOpen((v) => !v)}>
              <Download className="h-4 w-4" /> Экспорт
            </button>
            {exportOpen ? (
              <div className="cv-pop absolute right-0 top-9 flex w-52 flex-col" role="menu">
                <button type="button" role="menuitem" className="cv-menu-item" onClick={() => void exportPng(1)}>PNG ×1</button>
                <button type="button" role="menuitem" className="cv-menu-item" onClick={() => void exportPng(2)}>PNG ×2</button>
                <button type="button" role="menuitem" className="cv-menu-item" onClick={() => void exportSvgFile().finally(focusCanvas)}>SVG</button>
                <button type="button" role="menuitem" className="cv-menu-item" onClick={() => void exportPdf().finally(focusCanvas)}>PDF (A4)</button>
                <span className="cv-faint px-2.5 py-1 text-[length:var(--cv-fs-11)]">Выделение / рамка / весь холст</span>
              </div>
            ) : null}
          </div>
          {comments.canComment ? (
            <button
              type="button"
              className={`cv-btn cv-btn-ghost cv-btn-sm ${comments.placing ? "vd-canvas-btn-on" : ""}`}
              title="Комментарий: кликните по объекту или по точке холста (Esc — отмена)"
              data-testid="comment-button"
              aria-pressed={comments.placing}
              onClick={() => {
                setSide("comments");
                comments.setPlacing(!comments.placing);
              }}
            >
              <MessageSquare className="h-4 w-4" /> Комментарий
            </button>
          ) : (
            <button type="button" className="cv-btn cv-btn-ghost cv-btn-sm" data-testid="comment-button" onClick={() => setSide("comments")}>
              <MessageSquare className="h-4 w-4" /> Комментарии
            </button>
          )}
          <ShareButton canvasId={canvasId} visibility={props.visibility ?? "private"} compact />
          <span className="cv-dock-sep" />
          <button
            type="button"
            className={`cv-icon-btn cv-has-tip ${side ? "is-on" : ""}`}
            aria-label="Панель: слои и комментарии"
            onClick={() => {
              setSide((v) => (v ? null : "layers"));
              focusCanvas(); // старый P2 из dc452fd: после «Панель» фокус — в холст
            }}
            data-testid="sidebar-toggle"
          >
            <Layers />
            <span className="cv-tip cv-tip-below" style={{ left: "auto", right: 0, transform: "none" }}>Панель</span>
          </button>
        </div>
      </header>
      {notice ? (
        <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-[length:var(--cv-fs-12)]" style={{ background: "var(--cv-accent-soft)", color: "var(--cv-accent-text)" }} role="status">
          <span>{notice}</span>
          <button type="button" className="cv-icon-btn cv-icon-btn-sm" aria-label="Скрыть" onClick={() => setNotice("")}>
            ✕
          </button>
        </div>
      ) : null}
      <div className="relative flex min-h-0 flex-1">
        <div className="vd-canvas-host relative min-h-0 flex-1" ref={hostRef}>
          <Excalidraw
            excalidrawAPI={setApi}
            theme={crmTheme}
            initialData={initialData as never}
            onChange={onChange}
            onPointerUpdate={onPointerUpdate}
            onPointerUp={onPointerUp}
            isCollaborating={peers.length > 0}
            langCode="ru-RU"
            viewModeEnabled={!canEdit}
            generateIdForFile={generateIdForFile}
            UIOptions={uiOptions}
          >
            <MainMenu>
              <MainMenu.DefaultItems.SaveAsImage />
              <MainMenu.DefaultItems.ChangeCanvasBackground />
              <MainMenu.DefaultItems.Help />
            </MainMenu>
          </Excalidraw>
{api ? <CommentLayer ctl={comments} view={pinView} anchors={anchors} /> : null}
          {moodboardVideo ? (
            <MoodboardVideoOverlay
              canvasId={canvasId}
              elementId={moodboardVideo.elementId}
              assetKey={moodboardVideo.assetKey}
              box={moodboardVideo.box}
            />
          ) : null}
          {moodboardGifs.map((g) => (
            <MoodboardGifOverlay
              key={g.elementId}
              canvasId={canvasId}
              elementId={g.elementId}
              assetKey={g.assetKey}
              box={g.box}
              animate={g.animate}
              selected={selected.length === 1 && selected[0] === g.elementId}
              canEdit={canEdit}
              onToggleAnimate={(next) => {
                if (!api) return;
                api.updateScene({
                  elements: api.getSceneElementsIncludingDeleted().map((e) =>
                    e.id === g.elementId ? { ...e, customData: { ...(e.customData || {}), gifAnimate: next } } : e,
                  ),
                });
              }}
            />
          ))}
          <RemoteCursorsOverlay cursors={remoteCursors} />
          {leader ? (
            <div className="cv-acc cva-follow" role="status" data-testid="follow-banner" style={{ ["--peer" as string]: peerColor(leader.userId) }}>
              <Eye className="i" style={{ width: 14, height: 14 }} />
              <span>
                Вы следуете за <b>{shortName(leader.name)}</b> · Esc или любое действие — выйти
              </span>
              <button type="button" className="cva-icon sm" aria-label="Перестать следовать" onClick={stopFollowing} data-testid="follow-stop">
                <X className="i" style={{ width: 14, height: 14 }} />
              </button>
            </div>
          ) : null}
          <div className="cv-jam-dock" role="toolbar" aria-label="Инструменты мудборда" data-testid="jam-dock">
            {jam.map((g, gi) => {
              const items = g.filter((t) => !t.edit || canEdit);
              if (!items.length) return null;
              return (
                <span key={gi} className="flex items-end gap-1">
                  {gi > 0 ? <span className="cv-dock-sep mb-5" /> : null}
                  {items.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="cv-jam-tool cv-has-tip"
                      aria-label={t.label}
                      aria-pressed={!t.onClick ? activeTool === t.id : undefined}
                      data-testid={`jam-${t.id}`}
                      onClick={() => (t.onClick ? t.onClick() : pickTool(t.id))}
                    >
                      {t.id === "sticky" ? <span className="cv-sticky-stack" aria-hidden /> : <t.icon />}
                      <small>{t.label}</small>
                      <span className="cv-tip" role="tooltip">
                        {t.label}
                        {t.key ? <span className="cv-kbd">{t.key}</span> : null}
                      </span>
                    </button>
                  ))}
                </span>
              );
            })}
            {canEdit ? (
              <span className="mb-[22px] ml-1 flex items-center gap-1 border-l border-line pl-2" aria-label="Цвет стикера">
                {STICKY_COLORS.map((c) => (
                  <button
                    key={c.bg}
                    type="button"
                    title={`Стикер — ${c.name}`}
                    aria-label={`Стикер — ${c.name}`}
                    onClick={() => onStickyColor(c.bg)}
                    className="h-4 w-4 rounded-full border border-line"
                    style={{ background: c.bg }}
                  />
                ))}
              </span>
            ) : null}
            {canEdit && CONNECTORS_ENABLED && api && selected.length === 2 && connectPlanNow() ? (
              <button
                type="button"
                className="cv-btn cv-btn-ghost cv-btn-sm mb-[18px] ml-1"
                data-testid="jam-connect"
                title="Соединить два выделенных объекта связью-локтем"
                onClick={connectSelected}
              >
                <ArrowUpRight className="h-4 w-4" /> Соединить
              </button>
            ) : null}
            {canEdit && sectionSel ? (
              <span className="mb-[22px] ml-1 flex items-center gap-1 border-l border-line pl-2" aria-label="Цвет секции" data-testid="section-colors">
                {SECTION_COLORS.map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    title={`Секция — ${c.name}`}
                    aria-label={`Секция — ${c.name}`}
                    aria-pressed={sectionColor(sectionSel) === c.bg}
                    data-testid={`section-color-${c.bg ? c.bg.slice(1) : "none"}`}
                    onClick={() => onSectionColor(c.bg)}
                    className="h-4 w-4 rounded-full border border-line"
                    style={c.bg ? { background: c.bg } : { background: "linear-gradient(135deg, transparent 45%, #e03131 45%, #e03131 55%, transparent 55%)" }}
                  />
                ))}
              </span>
            ) : null}
          </div>
        </div>
        {side ? (
          <aside className="vd-canvas-panel cv-panel w-80 shrink-0 border-l border-line" data-testid="canvas-sidebar">
            <div className="cv-tabs border-b border-line pb-2" role="tablist">
              {([
                ["layers", "Слои"],
                ["comments", `Комментарии (${comments.openCount})`],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={side === id}
                  onClick={() => setSide(id)}
                  className="cv-tab"
                >
                  {label}
                </button>
              ))}
            </div>
            {side === "layers" ? <LayersPanel api={api} canEdit={canEdit} selected={selected} tick={view} /> : null}
            {side === "comments" ? (
              <div className="flex min-h-0 flex-1 flex-col" data-testid="board-comments">
                <CommentsPanel ctl={comments} ix={null} onClose={() => setSide(null)} describe={(id) => boardDescribe(boardEls(), id)} onJump={jumpToThread} />
              </div>
            ) : null}
          </aside>
        ) : null}
      </div>
    </div>
  );
}
