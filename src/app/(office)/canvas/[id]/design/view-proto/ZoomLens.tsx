"use client";

// Волна 5, п.45: лупа Z. Пока зажата Z, поверх сцены лежит прозрачный слой: клик — приблизить, Alt+клик — отдалить,
// рамка — зум в рамку. Отпустили Z или нажали Esc — слой исчезает, инструмент редактора не менялся.
// Z в полях ввода и при редактировании текста игнорируется (буква печатается как обычно).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { isLensKey, isTypingTarget, lensApply, lensGesture, rectFrom, type LensPoint, type LensRect, type LensView } from "@/lib/canvas-design/view-proto/zoom-lens";

type Props = {
  view: LensView;
  size: { w: number; h: number };
  onView: (v: LensView) => void;
};

export function ZoomLens({ view, size, onView }: Props) {
  const [held, setHeld] = useState(false);
  const [alt, setAlt] = useState(false);
  const [drag, setDrag] = useState<{ a: LensPoint; b: LensPoint } | null>(null);
  const heldRef = useRef(false);
  const dragRef = useRef<{ a: LensPoint; b: LensPoint } | null>(null);
  const live = useRef({ view, size, onView });
  const layerRef = useRef<HTMLDivElement | null>(null);
  // актуальные view/drag для обработчиков; не во время рендера (react-hooks/refs)
  useLayoutEffect(() => {
    live.current = { view, size, onView };
    dragRef.current = drag;
  });

  useEffect(() => {
    const off = () => {
      heldRef.current = false;
      setHeld(false);
      setAlt(false);
    };
    const down = (e: KeyboardEvent) => {
      if (e.key === "Alt" && heldRef.current) {
        e.preventDefault(); // без перехода в меню браузера
        setAlt(true);
        return;
      }
      if (isLensKey(e)) {
        if (isTypingTarget(e.target) || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        heldRef.current = true;
        setHeld(true);
        setAlt(e.altKey);
        return;
      }
      if (heldRef.current && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation(); // Esc не снимает выделение — только гасит лупу
        if (dragRef.current) setDrag(null);
        off();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "KeyZ") off();
      else if (e.key === "Alt") setAlt(false);
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", off);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", off);
    };
  }, []);

  const local = (e: { clientX: number; clientY: number }): LensPoint => {
    const r = layerRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = local(e);
    setDrag({ a: p, b: p });
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    setAlt(e.altKey || alt);
    if (!dragRef.current) return;
    const b = local(e);
    setDrag((d) => (d ? { a: d.a, b } : d));
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    setDrag(null);
    const b = local(e);
    const g = lensGesture(d.a, b);
    const { view: v, size: s, onView: set } = live.current;
    set(lensApply(v, g, d.a, e.altKey, s));
  };

  if (!held && !drag) return null;
  const box: LensRect | null = drag ? rectFrom(drag.a, drag.b) : null;
  const rectShown = box && Math.max(box.w, box.h) >= 4;
  return (
    <div
      ref={layerRef}
      className="cv-zoomlens"
      data-testid="zoom-lens"
      data-mode={alt ? "out" : "in"}
      style={{ cursor: alt ? "zoom-out" : "zoom-in" }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={() => setDrag(null)}
      onWheel={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {rectShown && box ? <div className="cv-zoomlens-rect" data-testid="zoom-lens-rect" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} /> : null}
    </div>
  );
}
