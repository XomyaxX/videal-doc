"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Group, Line, Shape, Text } from "react-konva";
import { layoutText } from "@videal-doc/canvas-export-import";
import type { NodeData, TextStyle } from "@/lib/canvas-ydoc";
import { blockLayout, hasBasics, type DrawPiece } from "@/lib/canvas-design/fonts/basics";
import { customUnderline, hasDetails, normalizeLink, underlineMarks } from "@/lib/canvas-design/fonts/details";
import { expandNodeMetrics, measureStyleWidth } from "@/lib/canvas-design/fonts/metrics";
import { konvaTextProps, textStyleOf } from "../NodeView";
import { currentCanvasId, ensureFace, faceState, fontVersion, subscribeFonts } from "./fontStatus";
import { useEnsureFont } from "./useEnsureFont";

function runFaces(n: NodeData) {
  const base = textStyleOf(n);
  const out: { family: string; weight: number; italic: boolean }[] = [];
  const seen = new Set<string>();
  const add = (family: string, weight: number, italic: boolean) => {
    const key = `${family}/${weight}/${italic ? 1 : 0}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ family, weight, italic });
  };
  for (const run of n.runs ?? []) {
    add(run.style.fontFamily || base.fontFamily, run.style.fontWeight || base.fontWeight, run.style.italic ?? Boolean(base.italic));
  }
  return out;
}

function openPieceLink(ev: MouseEvent, link: string | undefined) {
  if (!link || !(ev.ctrlKey || ev.metaKey)) return;
  const url = normalizeLink(link);
  if (!url) return;
  window.open(url, "_blank", "noopener,noreferrer");
}

function setLinkCursor(el: HTMLElement | null, on: boolean) {
  if (el) el.style.cursor = on ? "pointer" : "";
}

function PieceUnderline({ p }: { p: { x: number; y: number; dy?: number; text: string; style: TextStyle } }) {
  const marks = underlineMarks(p.text, p.style, measureStyleWidth);
  if (!marks.length) return null;
  const top = p.y + (p.dy ?? 0);
  return (
    <>
      {marks.map((m, i) =>
        m.wavy ? (
          <Shape
            key={i}
            listening={false}
            stroke={m.color}
            strokeWidth={m.thickness}
            sceneFunc={(ctx, shape) => {
              const y = top + m.y;
              const left = p.x + m.x;
              const step = Math.max(2, m.thickness * 2);
              ctx.beginPath();
              for (let x = 0; x <= m.w; x += step) {
                const yy = y + Math.sin((x / step) * Math.PI) * m.thickness;
                if (x === 0) ctx.moveTo(left + x, yy);
                else ctx.lineTo(left + x, yy);
              }
              ctx.strokeShape(shape);
            }}
          />
        ) : (
          <Line key={i} listening={false} points={[p.x + m.x, top + m.y, p.x + m.x + m.w, top + m.y]} stroke={m.color} strokeWidth={m.thickness} dash={m.dash} />
        ),
      )}
    </>
  );
}

function paintFamily(family: string, weight: number, italic: boolean): string | null {
  const st = faceState(family, weight, italic);
  if (!st || st.state === "loading") return null;
  if (st.state === "missing") return st.substitute;
  return st.family;
}

/** Текст рисуется только после загрузки шрифта (или решения о замене). Runs — отдельными кусками. */
export function FontText({ n }: { n: NodeData }) {
  const st = textStyleOf(n);
  const props = konvaTextProps(n);
  const ens = useEnsureFont(st.fontFamily, st.fontWeight || 400, Boolean(st.italic));
  const version = useSyncExternalStore(subscribeFonts, fontVersion, fontVersion);
  void version;
  const canvasId = currentCanvasId();
  const extraKey = (n.runs ?? []).map((r) => `${r.start}:${r.style.fontFamily ?? ""}:${r.style.fontWeight ?? ""}:${r.style.italic ?? ""}`).join("|");
  useEffect(() => {
    if (!canvasId || !n.runs?.length) return;
    for (const face of runFaces(n)) void ensureFace(canvasId, face.family, face.weight, face.italic);
  }, [canvasId, extraKey, n]);

  const basics = hasBasics(n) || hasDetails(n);

  if (!n.runs?.length && !basics) {
    if (!ens.ready) return null;
    return <Text {...props} fontFamily={ens.family} />;
  }

  if (basics) {
    const laid = blockLayout(n);
    const mode = n.textAutoResize ?? "width";
    let dy = 0;
    if (mode === "fixed") {
      const v = st.verticalAlign ?? "top";
      if (v === "middle") dy = Math.max(0, (n.h - laid.height) / 2);
      if (v === "bottom") dy = Math.max(0, n.h - laid.height);
    }
    const drawn: { x: number; y: number; dy: number; text: string; style: TextStyle; decoration: DrawPiece["decoration"]; family: string }[] = [];
    let missing = !ens.ready;
    for (const p of laid.pieces) {
      if (!p.text) continue;
      const family = paintFamily(p.style.fontFamily, p.style.fontWeight || 400, Boolean(p.style.italic));
      if (!family) missing = true;
      drawn.push({ x: p.x, y: p.y + dy, dy: p.dy ?? 0, text: p.text, style: p.style, decoration: p.decoration, family: family ?? p.style.fontFamily });
    }
    if (missing) return null;
    return (
      <Group>
        {drawn.map((p, i) => (
          <Text
            key={i}
            x={p.x}
            y={p.y + (p.dy ?? 0)}
            text={p.text}
            fontFamily={p.family}
            fontSize={p.style.fontSize}
            fontStyle={`${p.style.italic ? "italic " : ""}${p.style.fontWeight || 400}`}
            fill={p.style.color}
            letterSpacing={p.style.letterSpacing || 0}
            textDecoration={p.decoration === "none" || (p.decoration === "underline" && customUnderline(p.style)) ? undefined : p.decoration}
            wrap="none"
            onClick={(e) => openPieceLink(e.evt, p.style.link)}
            onMouseEnter={(e) => setLinkCursor(e.target.getStage()?.container() ?? null, Boolean(p.style.link))}
            onMouseLeave={(e) => setLinkCursor(e.target.getStage()?.container() ?? null, false)}
          />
        ))}
        {drawn.map((p, i) => (
          <PieceUnderline key={`u${i}`} p={p} />
        ))}
      </Group>
    );
  }

  const expanded = expandNodeMetrics(n);
  const style = textStyleOf(expanded);
  const mode = n.textAutoResize ?? "width";
  const boxW = Math.max(1, n.w);
  const lines = layoutText(expanded as never, style as never, (text, s) => measureStyleWidth(text, s as TextStyle), mode === "width" ? undefined : boxW);
  let y = 0;
  const totalH = lines.reduce((sum, line) => sum + line.lh, 0);
  if (mode === "fixed") {
    const v = style.verticalAlign ?? "top";
    if (v === "middle") y = Math.max(0, (n.h - totalH) / 2);
    if (v === "bottom") y = Math.max(0, n.h - totalH);
  }
  const pieces: { x: number; y: number; text: string; style: TextStyle; family: string }[] = [];
  let missing = !ens.ready;
  for (const line of lines) {
    const widths = line.segs.map((seg) => measureStyleWidth(seg.text, seg.style as TextStyle) + seg.text.length * ((seg.style as TextStyle).letterSpacing || 0));
    const lineW = widths.reduce((a, b) => a + b, 0);
    let x = 0;
    if (style.align === "center") x = (boxW - lineW) / 2;
    else if (style.align === "right" || style.align === "justify") x = style.align === "right" ? boxW - lineW : 0;
    const gaps = style.align === "justify" && line.segs.length > 1 ? Math.max(0, boxW - lineW) / (line.segs.length - 1) : 0;
    line.segs.forEach((seg, i) => {
      const segStyle = seg.style as TextStyle;
      const family = paintFamily(segStyle.fontFamily, segStyle.fontWeight || 400, Boolean(segStyle.italic));
      if (!family) missing = true;
      pieces.push({ x, y, text: seg.text, style: segStyle, family: family ?? segStyle.fontFamily });
      x += widths[i] + gaps;
    });
    y += line.lh;
  }
  if (missing) return null;
  return (
    <Group>
      {pieces.map((p, i) => (
        <Text
          key={i}
          x={p.x}
          y={p.y}
          text={p.text}
          fontFamily={p.family}
          fontSize={p.style.fontSize}
          fontStyle={`${p.style.italic ? "italic " : ""}${p.style.fontWeight || 400}`}
          fill={p.style.color}
          letterSpacing={p.style.letterSpacing || 0}
        />
      ))}
    </Group>
  );
}
