"use client";

/** Показ фреймов. Документ только читается: правок, сокета и кнопок изменения нет. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Layer, Stage } from "react-konva";
import * as Y from "yjs";
import { absBounds, absMatrix, apply, buildIndex, docToSnapshot, localFromAbs, matRotation, pageOf, type NodeData } from "@/lib/canvas-ydoc";
import {
  chromeInsets,
  contentBoundsInFrame,
  deviceChrome,
  fitFrame,
  frameIsUpright,
  panScroll,
  readFrameOverflow,
  scrollStart,
  scrollStyle,
  stageShift,
  stageSize,
} from "@/lib/canvas-design/view-proto/frame-present";
import {
  buildTransitions,
  fitPresent,
  presentClick,
  presentEntry,
  presentFrames,
  presentLinear,
  presentLinearCursor,
  reactionSource,
  type PresentCursor,
  type ProtoAnimation,
} from "@/lib/canvas-design/view-proto/prototype";
import { NodeView } from "../design/NodeView";
import "./present.css";

function nodeIdFrom(target: unknown): string | null {
  let cur = target as { name?: () => string; id?: () => string; getParent?: () => unknown } | null;
  while (cur && typeof cur.name === "function") {
    if (cur.name() === "vd-node" && typeof cur.id === "function" && cur.id()) return cur.id();
    cur = (cur.getParent?.() ?? null) as typeof cur;
  }
  return null;
}

export function PresentScreen({ canvasId, title, design, startPage }: { canvasId: string; title: string; design: boolean; startPage?: string | null }) {
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageHost = useRef<HTMLDivElement | null>(null);
  const screenRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const swallowClick = useRef(false);
  const alignKey = useRef("");
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [nodes, setNodes] = useState<Record<string, NodeData> | null>(null);
  const [cursor, setCursor] = useState<PresentCursor | null>(null);
  const [anim, setAnim] = useState<ProtoAnimation>("instant");
  const [tick, setTick] = useState(0);
  const [error, setError] = useState("");
  const [full, setFull] = useState(false);
  const back = `/canvas/${canvasId}`;

  useEffect(() => {
    rootRef.current?.focus();
  }, []);

  useEffect(() => {
    const el = stageHost.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [nodes, error, design]);

  useEffect(() => {
    if (!design) return;
    const doc = new Y.Doc();
    let cancelled = false;
    const fail = (message: string) => {
      if (!cancelled) setError(message);
    };
    void fetch(`/api/canvas/${canvasId}/doc`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          let message = `Не удалось открыть документ (${res.status})`;
          try {
            const body = (await res.json()) as { error?: string };
            if (body.error) message = body.error;
          } catch {
            /* ответ без JSON */
          }
          throw new Error(message);
        }
        return new Uint8Array(await res.arrayBuffer());
      })
      .then((bytes) => {
        if (cancelled) return;
        Y.applyUpdate(doc, bytes);
        const snap = docToSnapshot(doc).nodes;
        const entry = presentEntry(Object.values(snap), { pageId: startPage });
        setNodes(snap);
        setCursor(entry ? { frameId: entry.frameId, stack: [] } : null);
      })
      .catch((e: Error) => fail(e.message || "Не удалось открыть документ"));
    return () => {
      cancelled = true;
      doc.destroy();
    };
  }, [canvasId, design, startPage]);

  const ix = useMemo(() => buildIndex(nodes ?? {}), [nodes]);
  const pageId = cursor ? pageOf(ix, cursor.frameId) : null;
  const order = useMemo(() => (pageId ? presentFrames(Object.values(ix.byId), pageId) : []), [ix, pageId]);
  const orderIds = useMemo(() => order.map((f) => f.id), [order]);
  const frame = cursor ? ix.byId[cursor.frameId] : undefined;
  const placed = useMemo(() => {
    if (!frame) return null;
    const local = localFromAbs(ix, absMatrix(ix, frame.id), null, frame.w, frame.h);
    return { ...frame, x: local.x, y: local.y, rotation: local.rotation };
  }, [frame, ix]);
  const upright = frame ? frameIsUpright(matRotation(absMatrix(ix, frame.id))) : false;
  const overflow = frame && upright ? readFrameOverflow(frame.frameOverflow) : "none";
  const chrome = deviceChrome(frame?.frameDevice);
  const insets = upright ? chromeInsets(chrome.kind) : chromeInsets("none");
  const content = useMemo(
    () => (frame && upright ? contentBoundsInFrame(ix, frame.id) : { x: 0, y: 0, w: frame?.w ?? 0, h: frame?.h ?? 0 }),
    [frame, upright, ix],
  );
  const fit = frame && upright && size.w > 0 && size.h > 0 ? fitFrame({ w: frame.w, h: frame.h }, size, insets, 32) : null;
  const origin = frame && fit ? apply(absMatrix(ix, frame.id), { x: content.x, y: content.y }) : null;
  const shift = fit && origin ? stageShift(origin.x, origin.y, fit.scale) : { x: 0, y: 0 };
  const stageW = fit ? stageSize(content.w, fit.scale, fit.screenW) : 0;
  const stageH = fit ? stageSize(content.h, fit.scale, fit.screenH) : 0;
  const shown = placed && overflow !== "none" ? { ...placed, clipContent: false } : placed;
  const box = cursor ? absBounds(ix, cursor.frameId) : null;
  const view = !upright && box && size.w > 0 && size.h > 0 ? fitPresent(box, size, 32) : null;
  const transitions = useMemo(() => (pageId ? buildTransitions(Object.values(ix.byId), pageId) : []), [ix, pageId]);

  useLayoutEffect(() => {
    const el = screenRef.current;
    if (!el || !cursor || !fit) return;
    const key = `${cursor.frameId}:${overflow}:${content.x}:${content.y}:${fit.scale}`;
    if (alignKey.current === key) return;
    alignKey.current = key;
    const start = scrollStart(content, fit.scale);
    el.scrollLeft = start.left;
    el.scrollTop = start.top;
  }, [cursor, overflow, content, fit]);

  const show = useCallback((next: PresentCursor, animation: ProtoAnimation) => {
    setAnim(animation);
    setTick((n) => n + 1);
    setCursor(next);
  }, []);

  const linear = useCallback((dir: 1 | -1) => {
    if (!cursor) return;
    const next = presentLinearCursor(cursor, orderIds, dir);
    if (next) show(next, "slide");
  }, [cursor, orderIds, show]);

  const onStageClick = (target: unknown) => {
    if (swallowClick.current || drag.current?.moved) {
      swallowClick.current = false;
      return;
    }
    if (!cursor || !pageId) return;
    const hit = nodeIdFrom(target);
    const source = reactionSource(Object.values(ix.byId), hit, transitions);
    if (source) {
      const move = presentClick(cursor, source, transitions);
      if (!move) return;
      if (move.openUrl) window.open(move.openUrl, "_blank", "noopener,noreferrer");
      const sameFrame = move.cursor.frameId === cursor.frameId && move.cursor.stack.join("\0") === cursor.stack.join("\0");
      if (!sameFrame) show(move.cursor, move.animation);
      return;
    }
    linear(1);
  };

  const act = useRef({ linear, leave: () => router.push(back) });
  useEffect(() => {
    act.current = { linear, leave: () => router.push(back) };
  }, [linear, router, back]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.key === "Escape") {
        if (document.fullscreenElement) return;
        e.preventDefault();
        act.current.leave();
        return;
      }
      if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === " " || e.code === "Space") {
        e.preventDefault();
        act.current.linear(1);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        act.current.linear(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const sync = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (overflow === "none" || event.button !== 0) return;
    const el = screenRef.current;
    if (!el) return;
    drag.current = { x: event.clientX, y: event.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = drag.current;
    const el = screenRef.current;
    if (!gesture || !el) return;
    if ((event.buttons & 1) === 0) {
      drag.current = null;
      return;
    }
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.moved && Math.hypot(dx, dy) <= 4) return;
    gesture.moved = true;
    const next = panScroll(
      { left: gesture.left, top: gesture.top },
      { x: dx, y: dy },
      overflow,
      { left: Math.max(0, el.scrollWidth - el.clientWidth), top: Math.max(0, el.scrollHeight - el.clientHeight) },
    );
    el.scrollLeft = next.left;
    el.scrollTop = next.top;
  };

  const onPointerUp = () => {
    if (drag.current?.moved) {
      swallowClick.current = true;
      window.setTimeout(() => {
        swallowClick.current = false;
      }, 0);
    }
    drag.current = null;
  };

  const toggleFull = () => {
    const el = rootRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen();
  };

  const index = cursor ? orderIds.indexOf(cursor.frameId) : -1;
  const canPrev = Boolean(cursor && presentLinear(orderIds, cursor.frameId, -1));
  const canNext = Boolean(cursor && presentLinear(orderIds, cursor.frameId, 1));

  return (
    <div className="cv-present" ref={rootRef} tabIndex={-1} data-testid="present-screen" role="dialog" aria-label={`Презентация: ${title}`}>
      {!design ? (
        <div className="cv-present-msg">
          <p>Презентация есть у дизайн-холста.</p>
          <Link href={back} className="cv-present-btn">К холсту</Link>
        </div>
      ) : error ? (
        <div className="cv-present-msg">
          <p>{error}</p>
          <Link href={back} className="cv-present-btn">К холсту</Link>
        </div>
      ) : !nodes ? (
        <div className="cv-present-msg">Загружаю показ…</div>
      ) : !cursor || !frame ? (
        <div className="cv-present-msg">
          <p>На этом холсте нет фреймов для показа.</p>
          <Link href={back} className="cv-present-btn">К холсту</Link>
        </div>
      ) : (
        <div
          className="cv-present-stage"
          ref={stageHost}
          onClick={(event) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest?.("canvas, .cv-present-screen")) return;
            linear(1);
          }}
        >
          {placed ? (
            <div key={`${cursor.frameId}-${tick}`} className={`cv-present-anim ${anim === "dissolve" ? "is-dissolve" : anim === "slide" ? "is-slide" : ""}`}>
              {fit && shown ? (
                <div
                  className="cv-present-fit"
                  style={{ left: fit.left, top: fit.top, width: fit.outerW, height: fit.outerH }}
                  data-testid="present-device"
                  data-kind={chrome.kind}
                  data-device={chrome.presetId ?? ""}
                  data-overflow={overflow}
                >
                  {chrome.kind !== "none" ? <div className={`cv-present-bezel is-${chrome.kind}`} /> : null}
                  <div
                    ref={screenRef}
                    className={`cv-present-screen is-${chrome.kind}${overflow !== "none" ? " is-scroll" : ""}`}
                    style={{
                      left: insets.left,
                      top: insets.top,
                      width: fit.screenW,
                      height: fit.screenH,
                      touchAction: overflow === "none" ? "auto" : "none",
                      ...scrollStyle(overflow),
                    }}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                  >
                    <Stage width={stageW} height={stageH} x={shift.x} y={shift.y} scaleX={fit.scale} scaleY={fit.scale} onClick={(e) => onStageClick(e.target)}>
                      <Layer>
                        <NodeView n={shown} ix={ix} canvasId={canvasId} editingId={null} />
                      </Layer>
                    </Stage>
                  </div>
                </div>
              ) : view ? (
                <Stage width={size.w} height={size.h} x={view.x} y={view.y} scaleX={view.scale} scaleY={view.scale} onClick={(e) => onStageClick(e.target)}>
                  <Layer>
                    <NodeView n={placed} ix={ix} canvasId={canvasId} editingId={null} />
                  </Layer>
                </Stage>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
      <div className="cv-present-bar">
        <button type="button" className="cv-present-btn" data-testid="present-prev" disabled={!canPrev} onClick={() => linear(-1)}>
          Предыдущий
        </button>
        <button type="button" className="cv-present-btn" data-testid="present-next" disabled={!canNext} onClick={() => linear(1)}>
          Следующий
        </button>
        <span className="cv-present-name" data-testid="present-frame">
          {frame ? frame.name || "Фрейм" : title}
          {index >= 0 ? ` · ${index + 1} / ${orderIds.length}` : ""}
        </span>
        <button type="button" className="cv-present-btn" onClick={toggleFull}>
          {full ? "Окно" : "На весь экран"}
        </button>
        <Link href={back} className="cv-present-btn" data-testid="present-close">
          Закрыть
        </Link>
      </div>
    </div>
  );
}
