"use client";

/**
 * Редактор фото поверх холста. Превью ≤1600 px, полный кадр считает воркер по «Готово».
 * Стек операций — свой undo, в документ пишется один патч.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  Brush, BrushCleaning, Check, Crop, Eraser, FlipHorizontal2, FlipVertical2, Grid3x3, ImagePlus, Lasso, Redo2, RotateCcw, RotateCw, SlidersHorizontal, Square, Undo2, X,
} from "lucide-react";
import type { NodeData } from "@/lib/canvas-ydoc";
import { heicToJpegInWorker } from "@videal-doc/canvas-assets/browser";
import { postCanvasUpload } from "@/lib/canvas-upload-client";
import { applyOps } from "@/lib/canvas-design/image-edit/apply";
import type { ImageBuffer } from "@/lib/canvas-design/image-edit/buffer";
import { fitCropRect, normRectToPixels, type CropRect } from "@/lib/canvas-design/image-edit/crop";
import { frameAfterEdit, imageEditSource, parseEdit, replaceKeepingFrame, resetPatch } from "@/lib/canvas-design/image-edit/edit-doc";
import { historyCanRedo, historyCanUndo, historyFromOps, historyPush, historyRedo, historyUndo, type History } from "@/lib/canvas-design/image-edit/history";
import { previewSize } from "@/lib/canvas-design/image-edit/preview";
import { renderEdited } from "@/lib/canvas-design/image-edit/render-client";
import { ADJUST_ZERO, adjustIsZero, opsEqual, type AdjustOp, type Aspect, type ImageEdit, type ImageOp, type Pt, type Rgba } from "@/lib/canvas-design/image-edit/types";
import { identityGrid } from "@/lib/canvas-design/image-edit/warp";
import { brushPx, isSliderDraft, opsWithPending } from "@/lib/canvas-design/image-edit/pending";

type Tool = "brush" | "erase" | "restore" | "rect" | "lasso" | "crop" | "adjust" | "scale" | "skew" | "perspective" | "warp" | "liquify";
type SelState =
  | { shape: "rect"; rect: CropRect; invert: boolean }
  | { shape: "lasso"; points: Pt[]; invert: boolean };
type Session = {
  base: ImageBuffer;
  fullBlob: Blob;
  fullW: number;
  fullH: number;
  replaced: boolean;
  history: History<ImageOp[]>;
};
type Guides = {
  tool: Tool;
  sel: SelState | null;
  crop: CropRect;
  corners: [Pt, Pt, Pt, Pt];
  warp: Pt[];
};

const UNIT: [Pt, Pt, Pt, Pt] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export type ImageEditPatch = Partial<NodeData> & { edit?: ImageEdit };

function typingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLInputElement) {
    const type = t.type;
    return type !== "range" && type !== "checkbox" && type !== "radio" && type !== "color" && type !== "file" && type !== "button";
  }
  return t.isContentEditable;
}

function parseHex(hex: string): Rgba {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = Number.parseInt(full, 16);
  if (!Number.isFinite(n)) return { r: 0, g: 0, b: 0, a: 1 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
}

function fitNorm(rect: CropRect, aspect: Aspect, w: number, h: number): CropRect {
  const px = normRectToPixels(w, h, rect);
  const fitted = fitCropRect(w, h, px, aspect);
  return { x: fitted.x / w, y: fitted.y / h, w: fitted.w / w, h: fitted.h / h };
}

function previewFromBitmap(bmp: ImageBitmap): ImageBuffer {
  const ps = previewSize(bmp.width, bmp.height);
  const c = document.createElement("canvas");
  c.width = ps.width;
  c.height = ps.height;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("Нет холста");
  ctx.drawImage(bmp, 0, 0, ps.width, ps.height);
  const raw = ctx.getImageData(0, 0, ps.width, ps.height);
  return { width: ps.width, height: ps.height, data: new Uint8ClampedArray(raw.data) };
}

async function openBitmap(file: Blob): Promise<{ blob: Blob; bmp: ImageBitmap }> {
  try {
    return { blob: file, bmp: await createImageBitmap(file) };
  } catch {
    try {
      const conv = await heicToJpegInWorker(file);
      return { blob: conv.jpeg, bmp: await createImageBitmap(conv.jpeg) };
    } catch {
      throw new Error("Файл не открывается как фото");
    }
  }
}

function eventNorm(e: { clientX: number; clientY: number }, canvas: HTMLCanvasElement, loose: boolean): Pt {
  const r = canvas.getBoundingClientRect();
  const x = r.width ? (e.clientX - r.left) / r.width : 0;
  const y = r.height ? (e.clientY - r.top) / r.height : 0;
  if (loose) return { x: Math.min(1.5, Math.max(-0.5, x)), y: Math.min(1.5, Math.max(-0.5, y)) };
  return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
}

function nearest(points: Pt[], p: Pt, tol: number): number {
  let best = -1;
  let d = tol;
  for (let i = 0; i < points.length; i++) {
    const dist = Math.hypot(points[i].x - p.x, points[i].y - p.y);
    if (dist <= d) {
      d = dist;
      best = i;
    }
  }
  return best;
}

function paint(canvas: HTMLCanvasElement, shown: ImageBuffer, g: Guides) {
  if (canvas.width !== shown.width || canvas.height !== shown.height) {
    canvas.width = shown.width;
    canvas.height = shown.height;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const image = ctx.createImageData(shown.width, shown.height);
  image.data.set(shown.data);
  ctx.putImageData(image, 0, 0);
  const w = shown.width;
  const h = shown.height;
  const lw = Math.max(1, Math.round(Math.min(w, h) / 400));
  ctx.save();
  ctx.lineWidth = lw;
  if ((g.tool === "rect" || g.tool === "lasso") && g.sel) {
    ctx.strokeStyle = "#2f6fed";
    ctx.setLineDash([lw * 4, lw * 3]);
    if (g.sel.shape === "rect") {
      const r = g.sel.rect;
      ctx.strokeRect(r.x * w, r.y * h, r.w * w, r.h * h);
    } else if (g.sel.points.length) {
      ctx.beginPath();
      g.sel.points.forEach((p, i) => (i ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h)));
      ctx.closePath();
      ctx.stroke();
    }
  }
  if (g.tool === "crop") {
    const r = g.crop;
    const x = r.x * w;
    const y = r.y * h;
    const rw = r.w * w;
    const rh = r.h * h;
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(0, 0, w, Math.max(0, y));
    ctx.fillRect(0, y, Math.max(0, x), rh);
    ctx.fillRect(x + rw, y, Math.max(0, w - (x + rw)), rh);
    ctx.fillRect(0, y + rh, w, Math.max(0, h - (y + rh)));
    ctx.strokeStyle = "#ffffff";
    ctx.strokeRect(x, y, rw, rh);
  }
  if (g.tool === "perspective" || g.tool === "warp") {
    ctx.strokeStyle = "#ffffff";
    ctx.fillStyle = "#2f6fed";
    const pts = g.tool === "perspective" ? g.corners : g.warp;
    if (g.tool === "perspective") {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h)));
      ctx.closePath();
      ctx.stroke();
    } else {
      const cols = Math.max(1, Math.round(Math.sqrt(pts.length)));
      const rows = Math.max(1, Math.round(pts.length / cols));
      for (let j = 0; j < rows; j++) {
        ctx.beginPath();
        for (let i = 0; i < cols; i++) {
          const p = pts[j * cols + i];
          if (!p) continue;
          if (i) ctx.lineTo(p.x * w, p.y * h);
          else ctx.moveTo(p.x * w, p.y * h);
        }
        ctx.stroke();
      }
      for (let i = 0; i < cols; i++) {
        ctx.beginPath();
        for (let j = 0; j < rows; j++) {
          const p = pts[j * cols + i];
          if (!p) continue;
          if (j) ctx.lineTo(p.x * w, p.y * h);
          else ctx.moveTo(p.x * w, p.y * h);
        }
        ctx.stroke();
      }
    }
    const rad = Math.max(4, lw * 4);
    for (const p of pts) {
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function fileTitle(n: NodeData, suffix: string, ext: string): string {
  const base = (n.name || "фото").replace(/[/\\?%*:|"<>]/g, " ").trim() || "фото";
  return `${base}-${suffix}.${ext}`;
}

async function uploadAsset(canvasId: string, blob: Blob, name: string): Promise<string> {
  const res = await postCanvasUpload(`/api/canvas/${canvasId}/assets`, blob, name);
  const j = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!res.ok || !j.id) throw new Error(j.error || "Не удалось сохранить фото");
  return j.id;
}

function noopDraft(op: ImageOp): boolean {
  if (op.kind === "adjust") return adjustIsZero(op);
  if (op.kind === "scale") return op.sx === 1 && op.sy === 1;
  if (op.kind === "skew") return op.kx === 0 && op.ky === 0;
  if (op.kind === "brush" || op.kind === "liquify") return op.points.length === 0;
  return false;
}

export function ImageEditHost({
  canvasId,
  node,
  onCancel,
  onCommit,
}: {
  canvasId: string;
  node: NodeData;
  onCancel: () => void;
  onCommit: (patch: ImageEditPatch) => void;
}) {
  const sourceId = imageEditSource(node) ?? "";
  const nodeRef = useRef(node);
  const onCancelRef = useRef(onCancel);
  const onCommitRef = useRef(onCommit);

  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tool, setTool] = useState<Tool>("brush");
  const [draft, setDraft] = useState<ImageOp | null>(null);
  const [sel, setSel] = useState<SelState | null>(null);
  const [brushSize, setBrushSize] = useState(8);
  const [hardness, setHardness] = useState(70);
  const [opacity, setOpacity] = useState(100);
  const [brushColor, setBrushColor] = useState("#111111");
  const [fill, setFill] = useState("#2255cc");
  const [adjust, setAdjust] = useState<AdjustOp>(ADJUST_ZERO);
  const [sx, setSx] = useState(100);
  const [sy, setSy] = useState(100);
  const [kx, setKx] = useState(0);
  const [ky, setKy] = useState(0);
  const [corners, setCorners] = useState<[Pt, Pt, Pt, Pt]>(UNIT);
  const [warpCols, setWarpCols] = useState<3 | 4>(3);
  const [warpPts, setWarpPts] = useState<Pt[]>(() => identityGrid(3, 3));
  const [liqMode, setLiqMode] = useState<"shift" | "bloat" | "pinch">("shift");
  const [liqSize, setLiqSize] = useState(18);
  const [liqAmount, setLiqAmount] = useState(50);
  const [crop, setCrop] = useState<CropRect>({ x: 0, y: 0, w: 1, h: 1 });
  const [aspect, setAspect] = useState<Aspect>("free");
  const [rot, setRot] = useState(0);
  const [arb, setArb] = useState(15);

  const sessionRef = useRef(session);
  const draftRef = useRef(draft);
  const toolRef = useRef(tool);
  const selRef = useRef(sel);
  const cropRef = useRef(crop);
  const aspectRef = useRef(aspect);
  const rotRef = useRef(rot);
  const cornersRef = useRef(corners);
  const warpRef = useRef(warpPts);
  const warpColsRef = useRef(warpCols);
  const brushRef = useRef({ size: brushSize / 100, hardness: hardness / 100, opacity: opacity / 100, color: brushColor });
  const fillRef = useRef(fill);
  const liqRef = useRef({ mode: liqMode, size: liqSize / 100, amount: liqAmount / 100 });
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const drag = useRef<{ kind: string; ax: number; ay: number; index: number; points: Pt[] } | null>(null);

  useEffect(() => {
    nodeRef.current = node;
    onCancelRef.current = onCancel;
    onCommitRef.current = onCommit;
    sessionRef.current = session;
    draftRef.current = draft;
    toolRef.current = tool;
    selRef.current = sel;
    cropRef.current = crop;
    aspectRef.current = aspect;
    rotRef.current = rot;
    cornersRef.current = corners;
    warpRef.current = warpPts;
    warpColsRef.current = warpCols;
    brushRef.current = { size: brushSize / 100, hardness: hardness / 100, opacity: opacity / 100, color: brushColor };
    fillRef.current = fill;
    liqRef.current = { mode: liqMode, size: liqSize / 100, amount: liqAmount / 100 };
  });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let dead = false;
    const id = imageEditSource(nodeRef.current);
    if (!id) {
      setError("У фото нет файла");
      return;
    }
    setError("");
    setSession(null);
    setDraft(null);
    void (async () => {
      try {
        const res = await fetch(`/api/canvas/${canvasId}/image-edit/source?asset=${encodeURIComponent(id)}`, { cache: "no-store" });
        if (!res.ok) throw new Error("Не удалось открыть фото");
        const blob = await res.blob();
        const opened = await openBitmap(blob);
        const base = previewFromBitmap(opened.bmp);
        const fullW = opened.bmp.width;
        const fullH = opened.bmp.height;
        opened.bmp.close();
        if (dead) return;
        const edit = parseEdit(nodeRef.current.edit);
        setSession({ base, fullBlob: opened.blob, fullW, fullH, replaced: false, history: historyFromOps(edit?.ops ?? []) });
      } catch (e) {
        if (!dead) setError(e instanceof Error ? e.message : "Не удалось открыть фото");
      }
    })();
    return () => {
      dead = true;
    };
  }, [canvasId, sourceId]);

  // QA P1-5: незаписанный черновик ползунка (коррекция/масштаб/наклон) становится шагом до нового шага
  const resetSliders = useCallback(() => {
    setAdjust(ADJUST_ZERO);
    setSx(100);
    setSy(100);
    setKx(0);
    setKy(0);
  }, []);
  const pushOps = useCallback((op: ImageOp | null) => {
    const s = sessionRef.current;
    if (!s) return;
    const pending = isSliderDraft(draftRef.current) && draftRef.current !== op;
    const ops = opsWithPending(s.history.present, draftRef.current, op);
    draftRef.current = null;
    setDraft(null);
    if (pending) resetSliders();
    if (ops.length === s.history.present.length) return;
    const next = { ...s, history: historyPush(s.history, ops, opsEqual) };
    sessionRef.current = next;
    setSession(next);
  }, [resetSliders]);
  const pushOp = useCallback((op: ImageOp) => pushOps(op), [pushOps]);
  /** Смена инструмента записывает черновик ползунка шагом (раньше он молча пропадал при обрезке). */
  const switchTool = useCallback((next: Tool) => {
    if (isSliderDraft(draftRef.current)) pushOps(null);
    setTool(next);
  }, [pushOps]);

  const undo = useCallback(() => {
    const s = sessionRef.current;
    if (!s) return;
    const next = { ...s, history: historyUndo(s.history) };
    sessionRef.current = next;
    draftRef.current = null;
    setSession(next);
    setDraft(null);
  }, []);
  const redo = useCallback(() => {
    const s = sessionRef.current;
    if (!s) return;
    const next = { ...s, history: historyRedo(s.history) };
    sessionRef.current = next;
    draftRef.current = null;
    setSession(next);
    setDraft(null);
  }, []);

  const done = useCallback(async () => {
    if (busyRef.current) return;
    const s = sessionRef.current;
    const n = nodeRef.current;
    if (!s) return;
    const extra = draftRef.current;
    let ops = s.history.present;
    if (extra && !noopDraft(extra)) ops = [...ops, extra];
    const had = parseEdit(n.edit);
    if (ops.length === 0 && !s.replaced) {
      if (had && (had.ops.length > 0 || had.resultAssetId)) onCommitRef.current(resetPatch(n));
      else onCancelRef.current();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      let baseId = imageEditSource(n) || String(n.assetId || "");
      let blob = s.fullBlob;
      if (s.replaced) {
        const ext = blob.type.includes("png") ? "png" : blob.type.includes("webp") ? "webp" : "jpg";
        const name = blob instanceof File ? blob.name : fileTitle(n, "файл", ext);
        baseId = await uploadAsset(canvasId, blob, name);
        blob = s.fullBlob;
      }
      if (ops.length === 0) {
        onCommitRef.current({ ...replaceKeepingFrame({ x: n.x, y: n.y, w: n.w, h: n.h }, baseId), edit: undefined });
        return;
      }
      const rendered = await renderEdited(blob, ops);
      const resultId = await uploadAsset(canvasId, rendered.blob, fileTitle(n, "правка", "png"));
      const edit: ImageEdit = { baseAssetId: baseId, ops, resultAssetId: resultId };
      if (rendered.maskRuns.length) edit.mask = { width: rendered.width, height: rendered.height, runs: rendered.maskRuns };
      const patch: ImageEditPatch = { assetId: resultId, edit };
      if (!s.replaced) {
        const frame = frameAfterEdit(n, rendered.width, rendered.height, s.fullW, s.fullH);
        if (frame.w !== n.w || frame.h !== n.h) {
          patch.x = frame.x;
          patch.y = frame.y;
          patch.w = frame.w;
          patch.h = frame.h;
        }
      }
      onCommitRef.current(patch);
    } catch (e) {
      if (mounted.current) {
        setError(e instanceof Error ? e.message : "Не удалось сохранить");
        setBusy(false);
        busyRef.current = false;
      }
    }
  }, [canvasId]);

  const api = useRef({ undo, redo, done, setTool: switchTool, pushOp });
  useEffect(() => {
    api.current = { undo, redo, done, setTool: switchTool, pushOp };
  }, [undo, redo, done, switchTool, pushOp]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancelRef.current();
        return;
      }
      if (mod && e.code === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        void api.current.done();
        return;
      }
      if (mod && (e.code === "KeyZ" || e.code === "KeyY")) {
        e.preventDefault();
        e.stopPropagation();
        if (e.code === "KeyY" || e.shiftKey) api.current.redo();
        else api.current.undo();
        return;
      }
      if (typingTarget(e.target)) return;
      e.stopPropagation();
      const map: Partial<Record<string, Tool>> = {
        KeyB: "brush",
        KeyE: "erase",
        KeyJ: "restore",
        KeyM: "rect",
        KeyL: "lasso",
        KeyC: "crop",
      };
      const next = map[e.code];
      if (next && !mod && !e.altKey) {
        e.preventDefault();
        api.current.setTool(next);
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selRef.current) {
        e.preventDefault();
        const cur = selRef.current;
        const color = parseHex(fillRef.current);
        api.current.pushOp({
          kind: "selection",
          shape: cur.shape,
          rect: cur.shape === "rect" ? cur.rect : undefined,
          points: cur.shape === "lasso" ? cur.points : undefined,
          action: "delete",
          invert: cur.invert,
          color,
        });
        setSel(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const shown = useMemo(() => {
    if (!session) return null;
    const ops = draft && !noopDraft(draft) ? [...session.history.present, draft] : session.history.present;
    try {
      return applyOps(session.base, ops);
    } catch {
      return session.base;
    }
  }, [session, draft]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !shown) return;
    paint(c, shown, { tool, sel, crop, corners, warp: warpPts });
  }, [shown, tool, sel, crop, corners, warpPts]);

  const brushDraft = (points: Pt[], mode: "paint" | "erase" | "restore"): ImageOp => {
    const b = brushRef.current;
    return { kind: "brush", mode, size: b.size, hardness: b.hardness, opacity: b.opacity, color: mode === "paint" ? parseHex(b.color) : undefined, points };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (busy || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const loose = tool === "perspective" || tool === "warp";
    const p = eventNorm(e, e.currentTarget, loose);
    const rect = e.currentTarget.getBoundingClientRect();
    const tol = 16 / Math.max(1, rect.width);
    if (tool === "brush" || tool === "erase" || tool === "restore") {
      const mode = tool === "erase" ? "erase" : tool === "restore" ? "restore" : "paint";
      drag.current = { kind: "brush", ax: p.x, ay: p.y, index: -1, points: [p] };
      const op = brushDraft([p], mode);
      draftRef.current = op;
      setDraft(op);
      return;
    }
    if (tool === "liquify") {
      drag.current = { kind: "liquify", ax: p.x, ay: p.y, index: -1, points: [p] };
      const q = liqRef.current;
      const op: ImageOp = { kind: "liquify", mode: q.mode, size: q.size, amount: q.amount, points: [p] };
      draftRef.current = op;
      setDraft(op);
      return;
    }
    if (tool === "rect" || tool === "crop") {
      drag.current = { kind: tool, ax: p.x, ay: p.y, index: -1, points: [] };
      return;
    }
    if (tool === "lasso") {
      drag.current = { kind: "lasso", ax: p.x, ay: p.y, index: -1, points: [p] };
      setSel({ shape: "lasso", points: [p], invert: sel?.invert ?? false });
      return;
    }
    if (tool === "perspective") {
      const index = nearest(cornersRef.current, p, tol);
      if (index >= 0) drag.current = { kind: "perspective", ax: p.x, ay: p.y, index, points: [] };
      return;
    }
    if (tool === "warp") {
      const index = nearest(warpRef.current, p, tol);
      if (index >= 0) drag.current = { kind: "warp", ax: p.x, ay: p.y, index, points: [] };
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    const loose = d.kind === "perspective" || d.kind === "warp";
    const p = eventNorm(e, e.currentTarget, loose);
    if (d.kind === "brush") {
      const prev = d.points[d.points.length - 1];
      if (Math.hypot(p.x - prev.x, p.y - prev.y) < 0.002) return;
      d.points.push(p);
      const mode = toolRef.current === "erase" ? "erase" : toolRef.current === "restore" ? "restore" : "paint";
      const op = brushDraft(d.points, mode);
      draftRef.current = op;
      setDraft(op);
      return;
    }
    if (d.kind === "liquify") {
      const prev = d.points[d.points.length - 1];
      if (Math.hypot(p.x - prev.x, p.y - prev.y) < 0.002) return;
      d.points.push(p);
      const q = liqRef.current;
      const op: ImageOp = { kind: "liquify", mode: q.mode, size: q.size, amount: q.amount, points: d.points.slice() };
      draftRef.current = op;
      setDraft(op);
      return;
    }
    if (d.kind === "rect") {
      const rect = { x: Math.min(d.ax, p.x), y: Math.min(d.ay, p.y), w: Math.abs(p.x - d.ax), h: Math.abs(p.y - d.ay) };
      setSel({ shape: "rect", rect, invert: selRef.current?.invert ?? false });
      return;
    }
    if (d.kind === "crop") {
      let rect = { x: Math.min(d.ax, p.x), y: Math.min(d.ay, p.y), w: Math.abs(p.x - d.ax), h: Math.abs(p.y - d.ay) };
      const s = sessionRef.current;
      if (s && aspectRef.current !== "free") rect = fitNorm(rect, aspectRef.current, s.base.width, s.base.height);
      setCrop(rect);
      return;
    }
    if (d.kind === "lasso") {
      const prev = d.points[d.points.length - 1];
      if (Math.hypot(p.x - prev.x, p.y - prev.y) < 0.004) return;
      d.points.push(p);
      setSel({ shape: "lasso", points: d.points.slice(), invert: selRef.current?.invert ?? false });
      return;
    }
    if (d.kind === "perspective") {
      setCorners((prev) => {
        const next = prev.slice() as [Pt, Pt, Pt, Pt];
        next[d.index] = p;
        return next;
      });
      return;
    }
    if (d.kind === "warp") {
      setWarpPts((prev) => prev.map((q, i) => (i === d.index ? p : q)));
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === "brush") {
      const mode = toolRef.current === "erase" ? "erase" : toolRef.current === "restore" ? "restore" : "paint";
      const op = brushDraft(d.points, mode);
      if (!noopDraft(op)) pushOp(op);
      else setDraft(null);
      return;
    }
    if (d.kind === "liquify") {
      const q = liqRef.current;
      if (d.points.length && q.amount !== 0) pushOp({ kind: "liquify", mode: q.mode, size: q.size, amount: q.amount, points: d.points });
      else setDraft(null);
    }
  };

  const applySelection = (action: "delete" | "fill") => {
    const cur = selRef.current;
    if (!cur) return;
    pushOp({
      kind: "selection",
      shape: cur.shape,
      rect: cur.shape === "rect" ? cur.rect : undefined,
      points: cur.shape === "lasso" ? cur.points : undefined,
      action,
      invert: cur.invert,
      color: action === "fill" ? parseHex(fillRef.current) : undefined,
    });
    setSel(null);
  };

  const commitAdjust = () => {
    const d = draftRef.current;
    if (!d || d.kind !== "adjust") return;
    if (adjustIsZero(d)) setDraft(null);
    else pushOp(d);
    setAdjust(ADJUST_ZERO);
  };

  const commitScale = () => {
    const d = draftRef.current;
    if (!d || d.kind !== "scale") return;
    if (d.sx === 1 && d.sy === 1) setDraft(null);
    else pushOp(d);
    setSx(100);
    setSy(100);
  };

  const commitSkew = () => {
    const d = draftRef.current;
    if (!d || d.kind !== "skew") return;
    if (d.kx === 0 && d.ky === 0) setDraft(null);
    else pushOp(d);
    setKx(0);
    setKy(0);
  };

  const applyPerspective = () => {
    const c = cornersRef.current;
    const same = c.every((p, i) => Math.abs(p.x - UNIT[i].x) < 1e-4 && Math.abs(p.y - UNIT[i].y) < 1e-4);
    if (!same) pushOp({ kind: "perspective", corners: c.map((p) => ({ x: p.x, y: p.y })) as [Pt, Pt, Pt, Pt] });
    setCorners(UNIT);
  };

  const applyWarp = () => {
    const cols = warpColsRef.current;
    const id = identityGrid(cols, cols);
    const pts = warpRef.current;
    const same = pts.length === id.length && pts.every((p, i) => Math.abs(p.x - id[i].x) < 1e-4 && Math.abs(p.y - id[i].y) < 1e-4);
    if (!same) pushOp({ kind: "warp", cols, rows: cols, points: pts.map((p) => ({ x: p.x, y: p.y })) });
    setWarpPts(identityGrid(cols, cols));
  };

  const applyCrop = () => {
    const s = sessionRef.current;
    if (!s) return;
    const fitted = fitNorm(cropRef.current, aspectRef.current, s.base.width, s.base.height);
    const full = fitted.x < 0.01 && fitted.y < 0.01 && fitted.w > 0.98 && fitted.h > 0.98 && !rotRef.current;
    if (full) return;
    pushOp({ kind: "crop", x: fitted.x, y: fitted.y, w: fitted.w, h: fitted.h, rotation: rotRef.current, aspect: aspectRef.current });
    setCrop({ x: 0, y: 0, w: 1, h: 1 });
    setRot(0);
  };

  const replaceWith = async (file: File) => {
    if (busyRef.current) return;
    try {
      const opened = await openBitmap(file);
      const base = previewFromBitmap(opened.bmp);
      const fullW = opened.bmp.width;
      const fullH = opened.bmp.height;
      opened.bmp.close();
      setDraft(null);
      setSession((s) => (s ? { ...s, base, fullBlob: opened.blob, fullW, fullH, replaced: true } : s));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Файл не открывается как фото");
    }
  };

  const canUndo = session ? historyCanUndo(session.history) : false;
  const canRedo = session ? historyCanRedo(session.history) : false;
  // QA P2-17: размер после обрезки/поворота/масштаба — по текущему результату (превью → масштаб файла)
  const k = session && session.base.width > 0 ? session.fullW / session.base.width : 1;
  const outW = shown ? Math.max(1, Math.round(shown.width * k)) : 0;
  const outH = shown ? Math.max(1, Math.round(shown.height * k)) : 0;
  const note = !session
    ? "Открываю фото…"
    : session.base.width === session.fullW && session.base.height === session.fullH
      ? `Кадр ${outW || session.fullW}×${outH || session.fullH}`
      : `Превью ${session.base.width}×${session.base.height} · файл ${session.fullW}×${session.fullH}${outW && (outW !== session.fullW || outH !== session.fullH) ? ` → ${outW}×${outH}` : ""}`;

  const remember = (op: ImageOp) => {
    draftRef.current = op;
    setDraft(op);
  };
  const setScaleDraft = (nsx: number, nsy: number) => {
    setSx(nsx);
    setSy(nsy);
    remember({ kind: "scale", sx: nsx / 100, sy: nsy / 100 });
  };
  const setSkewDraft = (nkx: number, nky: number) => {
    setKx(nkx);
    setKy(nky);
    remember({ kind: "skew", kx: nkx, ky: nky });
  };
  const setAdjustKey = (key: keyof Omit<AdjustOp, "kind">, value: number) => {
    const next = { ...adjust, [key]: value };
    setAdjust(next);
    remember(next);
  };

  return (
    <div className="ie-root" data-testid="image-edit-root" role="dialog" aria-modal="true" aria-label="Редактор фото" aria-busy={busy} onWheel={(e) => e.stopPropagation()}>
      <div className="ie-bar">
        <strong className="px-1 text-[length:var(--cv-fs-13)]">Фото</strong>
        <span className="cv-muted text-[length:var(--cv-fs-12)]">{busy ? "Сохраняю…" : note}</span>
        <span className="cv-muted text-[length:var(--cv-fs-12)]">Шагов: {session?.history.present.length ?? 0}</span>
        <span className="flex-1" />
        <button type="button" className="cv-icon-btn cv-has-tip" data-testid="image-edit-undo" aria-label="Отменить шаг" disabled={!canUndo || busy} onClick={undo}>
          <Undo2 className="h-4 w-4" />
          <span className="cv-tip cv-tip-below">Отменить<span className="cv-kbd">Ctrl+Z</span></span>
        </button>
        <button type="button" className="cv-icon-btn cv-has-tip" data-testid="image-edit-redo" aria-label="Повторить шаг" disabled={!canRedo || busy} onClick={redo}>
          <Redo2 className="h-4 w-4" />
          <span className="cv-tip cv-tip-below">Повторить<span className="cv-kbd">Ctrl+Shift+Z</span></span>
        </button>
        <button type="button" className="vd-canvas-btn" data-testid="image-edit-cancel" disabled={busy} onClick={onCancel}>
          <X className="mr-1 inline h-3.5 w-3.5" /> Отмена
        </button>
        <button type="button" className="vd-canvas-btn vd-canvas-btn-on" data-testid="image-edit-done" disabled={busy || !session} onClick={() => void done()}>
          <Check className="mr-1 inline h-3.5 w-3.5" /> Готово
        </button>
      </div>
      <div className="ie-bar">
        <ToolBtn on={tool === "brush"} test="tool-brush" label="Кисть" kbd="B" disabled={busy} onClick={() => switchTool("brush")}><Brush className="h-4 w-4" /></ToolBtn>
        <ToolBtn on={tool === "erase"} test="tool-erase" label="Ластик" kbd="E" disabled={busy} onClick={() => switchTool("erase")}><Eraser className="h-4 w-4" /></ToolBtn>
        <ToolBtn on={tool === "restore"} test="tool-restore" label="Восстановить" kbd="J" disabled={busy} onClick={() => switchTool("restore")}><BrushCleaning className="h-4 w-4" /></ToolBtn>
        <ToolBtn on={tool === "rect"} test="tool-rect" label="Прямоугольник" kbd="M" disabled={busy} onClick={() => switchTool("rect")}><Square className="h-4 w-4" /></ToolBtn>
        <ToolBtn on={tool === "lasso"} test="tool-lasso" label="Лассо" kbd="L" disabled={busy} onClick={() => switchTool("lasso")}><Lasso className="h-4 w-4" /></ToolBtn>
        <ToolBtn on={tool === "crop"} test="tool-crop" label="Обрезка" kbd="C" disabled={busy} onClick={() => switchTool("crop")}><Crop className="h-4 w-4" /></ToolBtn>
        <ToolBtn on={tool === "adjust"} test="tool-adjust" label="Коррекция" disabled={busy} onClick={() => switchTool("adjust")}><SlidersHorizontal className="h-4 w-4" /></ToolBtn>
        <ToolBtn on={tool === "scale"} test="tool-scale" label="Масштаб" disabled={busy} onClick={() => switchTool("scale")}><span className="text-[11px]">±</span></ToolBtn>
        <ToolBtn on={tool === "skew"} test="tool-skew" label="Наклон" disabled={busy} onClick={() => switchTool("skew")}><span className="text-[11px]">∠</span></ToolBtn>
        <ToolBtn on={tool === "perspective"} test="tool-perspective" label="Перспектива" disabled={busy} onClick={() => switchTool("perspective")}><span className="text-[11px]">◇</span></ToolBtn>
        <ToolBtn on={tool === "warp"} test="tool-warp" label="Сетка" disabled={busy} onClick={() => switchTool("warp")}><Grid3x3 className="h-4 w-4" /></ToolBtn>
        <ToolBtn on={tool === "liquify"} test="tool-liquify" label="Пластика" disabled={busy} onClick={() => switchTool("liquify")}><span className="text-[11px]">~</span></ToolBtn>
        <button type="button" className="cv-icon-btn cv-has-tip" data-testid="tool-flip-x" aria-label="Отразить по горизонтали" disabled={busy || !session} onClick={() => pushOp({ kind: "flip", axis: "x" })}>
          <FlipHorizontal2 className="h-4 w-4" />
          <span className="cv-tip cv-tip-below">Отразить по горизонтали</span>
        </button>
        <button type="button" className="cv-icon-btn cv-has-tip" data-testid="tool-flip-y" aria-label="Отразить по вертикали" disabled={busy || !session} onClick={() => pushOp({ kind: "flip", axis: "y" })}>
          <FlipVertical2 className="h-4 w-4" />
          <span className="cv-tip cv-tip-below">Отразить по вертикали</span>
        </button>
        <button type="button" className="cv-icon-btn cv-has-tip" data-testid="tool-rotate-ccw" aria-label="Повернуть на 90° против часовой" disabled={busy || !session} onClick={() => pushOp({ kind: "rotate", degrees: -90 })}>
          <RotateCcw className="h-4 w-4" />
          <span className="cv-tip cv-tip-below">−90°</span>
        </button>
        <button type="button" className="cv-icon-btn cv-has-tip" data-testid="tool-rotate-cw" aria-label="Повернуть на 90° по часовой" disabled={busy || !session} onClick={() => pushOp({ kind: "rotate", degrees: 90 })}>
          <RotateCw className="h-4 w-4" />
          <span className="cv-tip cv-tip-below">+90°</span>
        </button>
        <button type="button" className="cv-icon-btn cv-has-tip" data-testid="tool-replace" aria-label="Заменить файл" disabled={busy || !session} onClick={() => fileRef.current?.click()}>
          <ImagePlus className="h-4 w-4" />
          <span className="cv-tip cv-tip-below">Заменить файл</span>
        </button>
        <input ref={fileRef} type="file" accept="image/*,.heic,.heif" className="hidden" data-testid="image-edit-file" onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void replaceWith(f);
        }} />
      </div>
      <div className="ie-stage">
        {shown ? (
          <canvas
            ref={canvasRef}
            data-testid="image-edit-canvas"
            className="ie-canvas"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          />
        ) : (
          <p className="cv-muted">{error || "Открываю фото…"}</p>
        )}
      </div>
      <div className="ie-bar ie-options">
        {tool === "brush" || tool === "erase" || tool === "restore" ? (
          <>
            {/* QA P2-16: радиус кисти — доля меньшей стороны кадра; показываем диаметр в px файла */}
            <Range label="Размер, % кадра" min={1} max={40} value={brushSize} onChange={setBrushSize} suffix={session ? `⌀ ${brushPx(brushSize, session.fullW, session.fullH)} px` : undefined} />
            <Range label="Жёсткость" min={0} max={100} value={hardness} onChange={setHardness} />
            <Range label="Прозрачность" min={1} max={100} value={opacity} onChange={setOpacity} />
            {tool === "brush" ? <input type="color" aria-label="Цвет кисти" value={brushColor} onChange={(e) => setBrushColor(e.target.value)} /> : null}
            <span className="cv-muted text-[length:var(--cv-fs-12)]">{tool === "erase" ? "Ластик пишет в прозрачность, пиксели исходника остаются." : tool === "restore" ? "Возвращает пиксели исходника этого шага." : "Кисть рисует поверх."}</span>
          </>
        ) : null}
        {tool === "rect" || tool === "lasso" ? (
          <>
            <button type="button" className="vd-canvas-btn" data-testid="selection-delete" disabled={!sel || busy} onClick={() => applySelection("delete")}>Удалить</button>
            <button type="button" className="vd-canvas-btn" data-testid="selection-fill" disabled={!sel || busy} onClick={() => applySelection("fill")}>Залить</button>
            <input type="color" aria-label="Цвет заливки" value={fill} onChange={(e) => setFill(e.target.value)} />
            <button type="button" className={`vd-canvas-btn${sel?.invert ? " vd-canvas-btn-on" : ""}`} data-testid="selection-invert" disabled={!sel || busy} onClick={() => setSel((cur) => (cur ? { ...cur, invert: !cur.invert } : cur))}>Инверсия</button>
            <span className="cv-muted text-[length:var(--cv-fs-12)]">Delete стирает выделенное в прозрачность. Восстановление кистью может вернуть.</span>
          </>
        ) : null}
        {tool === "crop" ? (
          <>
            {(["free", "1:1", "4:3", "16:9", "source"] as Aspect[]).map((a) => (
              <button key={a} type="button" className={`vd-canvas-btn${aspect === a ? " vd-canvas-btn-on" : ""}`} data-testid={`crop-${a}`} onClick={() => {
                setAspect(a);
                const s = sessionRef.current;
                if (s) setCrop((r) => fitNorm(r, a, s.base.width, s.base.height));
              }}>{a === "free" ? "Свободно" : a === "source" ? "Как у фото" : a}</button>
            ))}
            <Range label="Поворот" min={-180} max={180} value={rot} onChange={setRot} />
            <button type="button" className="vd-canvas-btn" data-testid="crop-apply" disabled={busy || !session} onClick={applyCrop}>Обрезать</button>
          </>
        ) : null}
        {tool === "adjust" ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 md:grid-cols-4">
            <Range label="Яркость" min={-100} max={100} value={adjust.brightness} onChange={(v) => setAdjustKey("brightness", v)} onCommit={commitAdjust} />
            <Range label="Контраст" min={-100} max={100} value={adjust.contrast} onChange={(v) => setAdjustKey("contrast", v)} onCommit={commitAdjust} />
            <Range label="Насыщенность" min={-100} max={100} value={adjust.saturation} onChange={(v) => setAdjustKey("saturation", v)} onCommit={commitAdjust} />
            <Range label="Экспозиция" min={-100} max={100} value={adjust.exposure} onChange={(v) => setAdjustKey("exposure", v)} onCommit={commitAdjust} />
            <Range label="Температура" min={-100} max={100} value={adjust.temperature} onChange={(v) => setAdjustKey("temperature", v)} onCommit={commitAdjust} />
            <Range label="Тон" min={-180} max={180} value={adjust.hue} onChange={(v) => setAdjustKey("hue", v)} onCommit={commitAdjust} />
            <Range label="Резкость" min={0} max={100} value={adjust.sharpness} onChange={(v) => setAdjustKey("sharpness", v)} onCommit={commitAdjust} />
            <Range label="Размытие" min={0} max={40} value={adjust.blur} onChange={(v) => setAdjustKey("blur", v)} onCommit={commitAdjust} />
          </div>
        ) : null}
        {tool === "scale" ? (
          <>
            <Range label="По ширине" min={5} max={800} value={sx} onChange={(v) => setScaleDraft(v, sy)} onCommit={commitScale} />
            <Range label="По высоте" min={5} max={800} value={sy} onChange={(v) => setScaleDraft(sx, v)} onCommit={commitScale} />
            <span className="cv-muted text-[length:var(--cv-fs-12)]">100 — как сейчас. Отпускание записывает шаг.</span>
          </>
        ) : null}
        {tool === "skew" ? (
          <>
            <Range label="По горизонтали" min={-60} max={60} value={kx} onChange={(v) => setSkewDraft(v, ky)} onCommit={commitSkew} />
            <Range label="По вертикали" min={-60} max={60} value={ky} onChange={(v) => setSkewDraft(kx, v)} onCommit={commitSkew} />
          </>
        ) : null}
        {tool === "perspective" ? (
          <>
            <span className="cv-muted text-[length:var(--cv-fs-12)]">Потяните четыре угла. Превью не двигается, пока не нажмёте «Применить».</span>
            <button type="button" className="vd-canvas-btn" data-testid="perspective-apply" disabled={busy} onClick={applyPerspective}>Применить</button>
          </>
        ) : null}
        {tool === "warp" ? (
          <>
            <button type="button" className={`vd-canvas-btn${warpCols === 3 ? " vd-canvas-btn-on" : ""}`} onClick={() => { setWarpCols(3); setWarpPts(identityGrid(3, 3)); }}>3×3</button>
            <button type="button" className={`vd-canvas-btn${warpCols === 4 ? " vd-canvas-btn-on" : ""}`} onClick={() => { setWarpCols(4); setWarpPts(identityGrid(4, 4)); }}>4×4</button>
            <button type="button" className="vd-canvas-btn" data-testid="warp-apply" disabled={busy} onClick={applyWarp}>Применить</button>
          </>
        ) : null}
        {tool === "liquify" ? (
          <>
            <button type="button" className={`vd-canvas-btn${liqMode === "shift" ? " vd-canvas-btn-on" : ""}`} onClick={() => setLiqMode("shift")}>Сдвиг</button>
            <button type="button" className={`vd-canvas-btn${liqMode === "bloat" ? " vd-canvas-btn-on" : ""}`} onClick={() => setLiqMode("bloat")}>Вздутие</button>
            <button type="button" className={`vd-canvas-btn${liqMode === "pinch" ? " vd-canvas-btn-on" : ""}`} onClick={() => setLiqMode("pinch")}>Сжатие</button>
            <Range label="Размер" min={2} max={50} value={liqSize} onChange={setLiqSize} />
            <Range label="Сила" min={-100} max={100} value={liqAmount} onChange={setLiqAmount} />
          </>
        ) : null}
        <label className="ml-auto flex items-center gap-1 text-[length:var(--cv-fs-12)]">
          Угол
          <input className="cv-field w-16" type="number" aria-label="Произвольный угол" value={arb} min={-360} max={360} onChange={(e) => setArb(Number(e.target.value) || 0)} />
          <button type="button" className="vd-canvas-btn" data-testid="tool-rotate-arb" disabled={busy || !session || !arb} onClick={() => pushOp({ kind: "rotate", degrees: arb })}>Повернуть</button>
        </label>
      </div>
      {error ? <p className="ie-error" role="alert">{error}</p> : null}
    </div>
  );
}

function ToolBtn({ on, test, label, kbd, disabled, onClick, children }: { on: boolean; test: string; label: string; kbd?: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`cv-icon-btn cv-has-tip${on ? " is-on" : ""}`} aria-pressed={on} aria-label={label} data-testid={test} disabled={disabled} onClick={onClick}>
      {children}
      <span className="cv-tip cv-tip-below">{label}{kbd ? <span className="cv-kbd">{kbd}</span> : null}</span>
    </button>
  );
}

function Range({ label, min, max, value, onChange, onCommit, suffix }: { label: string; min: number; max: number; value: number; onChange: (v: number) => void; onCommit?: () => void; suffix?: string }) {
  return (
    <label className="flex items-center gap-2 text-[length:var(--cv-fs-12)]">
      <span className="w-28 shrink-0">{label}</span>
      <input type="range" min={min} max={max} step={1} value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} onPointerUp={onCommit} onKeyUp={onCommit} />
      <span className="cv-num w-8 text-right">{value}</span>
      {suffix ? <span className="cv-muted whitespace-nowrap" data-testid="range-suffix">{suffix}</span> : null}
    </label>
  );
}
