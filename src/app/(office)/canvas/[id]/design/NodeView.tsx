"use client";

/** Рендер узла модели (SCHEMA §2.1/§2.3) в Konva. Узел = Group с центром в (x+w/2, y+h/2), offset (w/2, h/2), поворот. */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type Konva from "konva";
import { Ellipse, Group, Image as KImage, Line, Rect, Text } from "react-konva";
import { childrenOf, DEFAULT_TEXT_STYLE, type NodeData, type NodeIndex, type Paint, type TextStyle } from "@/lib/canvas-ydoc";
import { maskOutline, tracePath } from "@/lib/canvas-design/layers-vector/mask";
import { nodeShapePath } from "@/lib/canvas-design/layers-vector/shapes";
import { ellipseArcActive } from "@/lib/canvas-design/layers-vector/ellipse-arc";
import { BooleanShape, VectorPath } from "./layers-vector/BooleanShape";
import { ArrowHeads } from "./layers-vector/ArrowHeads";
import { mapImageBoxToNode, OPAQUE_ALPHA, opaqueAlphaBounds } from "@/lib/canvas-image-hit";
import { isGifAssetMeta, isVideoAssetMeta, useAssetMeta } from "@/lib/canvas-video-assets";
import { GifShape } from "./GifShape";
import { VideoShape } from "./VideoShape";
// [grok-F] begin
import { displayAssetId } from "@/lib/canvas-design/image-edit/edit-doc";
import { drawPlanKey, imageDrawPlan } from "@/lib/canvas-design/image-edit/fit-mode";
import { figmaAdjustIsZero, readFigmaAdjust } from "@/lib/canvas-design/image-edit/figma-adjust";
import { useAdjustLive } from "./image-edit/adjust-live";
import { paintFigmaAdjust } from "./image-edit/adjust-paint";
import { imageFillElement } from "./image-edit/ImageFillShape";
// [grok-F] end
import { paintProps, rgba, strokeInset, strokeProps } from "./paint";
// [grok-B] begin
import { EffectStack } from "./layout-system/EffectStack";
import { displayedFills } from "@/lib/canvas-design/layout-system/text-paint";
import { readSides, sideBands, supportsSideStroke } from "@/lib/canvas-design/layout-system/stroke-sides";
import { GradientFill } from "./layout-system/GradientFill";
// [grok-B] end
// [grok-D] begin — vector.path и коннектор Autoflow
import { VectorPathShape } from "./plugins/shapes";
import { ConnectorShape } from "./plugins/autoflow/Shape";
// [grok-D] end
// [grok-E] begin
import { FontText } from "./fonts/FontText";
import { lineHeightRatio } from "@/lib/canvas-design/fonts/metrics";
// [grok-E] end
// [grok-C] begin
import { arrowStroke } from "@/lib/canvas-design/view-proto/arrow-head";
import { SectionShape } from "./view-proto/SectionShape";
// [grok-C] end

export const AUTO_LH = 1.2;

export function textStyleOf(n: NodeData): TextStyle {
  return { ...DEFAULT_TEXT_STYLE, ...(n.style ?? {}) };
}

export function konvaTextProps(n: NodeData) {
  const st = textStyleOf(n);
  const lh = lineHeightRatio(st);
  const mode = (n.textAutoResize as string | undefined) ?? "width";
  return {
    text: String(n.text ?? ""),
    fontFamily: st.fontFamily,
    fontSize: st.fontSize,
    fontStyle: `${st.italic ? "italic " : ""}${st.fontWeight || 400}`,
    lineHeight: lh,
    letterSpacing: st.letterSpacing || 0,
    align: st.align === "justify" ? "justify" : st.align,
    fill: st.color,
    width: mode === "width" ? undefined : Math.max(1, n.w),
    height: mode === "fixed" ? Math.max(1, n.h) : undefined,
    verticalAlign: mode === "fixed" ? (st.verticalAlign ?? "top") : "top",
    wrap: mode === "width" ? "none" : "word",
  } as const;
}

const imgCache = new Map<string, HTMLImageElement>();
function useImg(src: string | null) {
  const [img, setImg] = useState<HTMLImageElement | null>(() => (src ? (imgCache.get(src) ?? null) : null));
  useEffect(() => {
    if (!src) return;
    const hit = imgCache.get(src);
    if (hit?.complete) {
      setImg(hit);
      return;
    }
    const el = hit ?? new window.Image();
    if (!hit) {
      el.src = src;
      imgCache.set(src, el);
    }
    const on = () => setImg(el);
    el.addEventListener("load", on);
    return () => el.removeEventListener("load", on);
  }, [src]);
  return img;
}

function clipRounded(n: NodeData, inner: React.ReactNode) {
  const round = (n.cornerRadius ?? []).some((v) => v > 0);
  if (!round) return inner;
  return <Group clipFunc={(ctx) => tracePath(ctx, nodeShapePath(n))}>{inner}</Group>;
}

function ImageShape({ n, canvasId }: { n: NodeData; canvasId: string }) {
  // [grok-F] begin
  const shownId = displayAssetId(n);
  const img = useImg(shownId ? `/api/canvas/${canvasId}/assets/${shownId}` : null);
  const liveAdj = useAdjustLive(n.id);
  const storedAdj = n.adjustments;
  const adj = useMemo(() => liveAdj ?? readFigmaAdjust(storedAdj), [liveAdj, storedAdj]);
  const [painted, setPainted] = useState<HTMLCanvasElement | null>(null);
  useEffect(() => {
    let dead = false;
    const id = requestAnimationFrame(() => {
      if (dead) return;
      if (!img || figmaAdjustIsZero(adj)) setPainted(null);
      else setPainted(paintFigmaAdjust(img, adj));
    });
    return () => {
      dead = true;
      cancelAnimationFrame(id);
    };
  }, [img, adj]);
  // [grok-F] end
  const ref = useRef<Konva.Node | null>(null);
  const [tightHit, setTightHit] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [alphaHit, setAlphaHit] = useState(false);
  const fit = (n.fit as string | undefined) ?? "fill";
  const bitmap = img && painted && !figmaAdjustIsZero(adj) ? painted : img;
  const iw = bitmap ? (bitmap instanceof HTMLCanvasElement ? bitmap.width : bitmap.naturalWidth || 1) : 1;
  const ih = bitmap ? (bitmap instanceof HTMLCanvasElement ? bitmap.height : bitmap.naturalHeight || 1) : 1;
  // [grok-F] begin
  const plan = imageDrawPlan({ fit, imgW: iw, imgH: ih, nodeW: n.w, nodeH: n.h, tileScale: n.tileScale, crop: n.imageCrop });
  const planKey = drawPlanKey(plan);
  // [grok-F] end

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !bitmap || (bitmap instanceof HTMLImageElement && !bitmap.complete)) {
      setAlphaHit(false);
      setTightHit(null);
      return;
    }
    // Предпочтительно: хит по альфе (cache + drawHitFromCache). Тот же origin, cookies сессии сохраняются — crossOrigin не ставим.
    try {
      node.clearCache();
      node.cache({ pixelRatio: 1 });
      (node as Konva.Node & { drawHitFromCache(alpha: number): void }).drawHitFromCache(OPAQUE_ALPHA);
      setAlphaHit(true);
      setTightHit(null);
      return;
    } catch {
      /* taint/CORS или сбой cache — ниже bbox непрозрачных пикселей */
    }
    try {
      const c = document.createElement("canvas");
      c.width = iw;
      c.height = ih;
      const ctx = c.getContext("2d");
      if (!ctx) throw new Error("no-2d");
      ctx.drawImage(bitmap, 0, 0);
      const raw = ctx.getImageData(0, 0, c.width, c.height);
      const b = opaqueAlphaBounds(raw.data, c.width, c.height, OPAQUE_ALPHA);
      setAlphaHit(false);
      setTightHit(b ? mapImageBoxToNode(b, c.width, c.height, n.w, n.h, fit) : { x: 0, y: 0, w: 0, h: 0 });
    } catch {
      // оба пути требуют непрозрачный canvas; оставляем штатный прямоугольный хит Konva
      setAlphaHit(false);
      setTightHit(null);
    }
  }, [bitmap, img, iw, ih, n.w, n.h, fit, shownId, planKey]);

  if (!img || !bitmap) return clipRounded(n, <Rect width={n.w} height={n.h} fill="#E5E5E5" />);
  const draw = bitmap;
  const useTight = Boolean(tightHit && tightHit.w > 0 && tightHit.h > 0);
  const listening = !useTight;
  const hitName = alphaHit ? "vd-image-alpha-hit" : "vd-image";
  let imageNode: React.ReactNode;
  // [grok-F] begin
  const shapeRef = ref as RefObject<Konva.Image | null>;
  if (plan.kind === "contain") {
    imageNode = (
      <KImage ref={shapeRef} image={draw} x={plan.x} y={plan.y} width={plan.w} height={plan.h} listening={listening} name={hitName} />
    );
  } else if (plan.kind === "place") {
    const p = plan.place;
    const dw = p.sw * n.w;
    const dh = p.sh * n.h;
    const left = p.ox * n.w;
    const top = p.oy * n.h;
    imageNode = (
      <Group ref={ref as RefObject<Konva.Group | null>} clipX={0} clipY={0} clipWidth={n.w} clipHeight={n.h} listening={listening} name={hitName}>
        <KImage image={draw} x={left + dw / 2} y={top + dh / 2} offsetX={dw / 2} offsetY={dh / 2} width={dw} height={dh} rotation={p.rotation} listening={false} />
      </Group>
    );
  } else if (plan.kind === "tile") {
    imageNode = (
      <Rect
        ref={ref as RefObject<Konva.Rect | null>}
        width={n.w}
        height={n.h}
        fillPatternImage={draw as HTMLImageElement}
        fillPatternScaleX={plan.scale}
        fillPatternScaleY={plan.scale}
        fillPatternRepeat="repeat"
        listening={listening}
        name={hitName}
      />
    );
  } else {
    imageNode = <KImage ref={shapeRef} image={draw} width={n.w} height={n.h} crop={plan.crop} listening={listening} name={hitName} />;
  }
  // [grok-F] end
  const inner = (
    <>
      {imageNode}
      {useTight && tightHit ? <Rect x={tightHit.x} y={tightHit.y} width={tightHit.w} height={tightHit.h} fill="transparent" name="vd-hit" /> : null}
    </>
  );
  return clipRounded(n, inner); // [grok-A] скругление картинки
}

// [grok-B] begin — угловой и ромб на глифах: Konva умеет только linear/radial, иначе первый стоп
function glyphFill(p: Paint, w: number, h: number): Record<string, unknown> | null {
  const pp = paintProps(p, w, h);
  if (pp) return pp;
  if ((p.type === "angular" || p.type === "diamond") && p.visible !== false) {
    const stop = p.stops[0];
    return { fill: rgba(stop?.color ?? "#000000", (stop?.opacity ?? 1) * (p.opacity ?? 1)) };
  }
  return null;
}
// [grok-B] end

function Shapes({ n, canvasId }: { n: NodeData; canvasId: string }) {
  const out: React.ReactNode[] = [];
  const r = n.cornerRadius ?? [0, 0, 0, 0];
  const radius = r.every((v) => v === r[0]) ? r[0] : r;
  // [grok-B] begin — компонент и экземпляр рисуются как фрейм (заливка и обводка)
  if (n.type === "rect" || n.type === "frame" || n.type === "component" || n.type === "instance" || n.type === "section") {
  // [grok-B] end
    // [grok-C] begin — секция: подложка цвета метки и имя; заливки F рисуются поверх
    if (n.type === "section") out.push(<SectionShape key="sec" n={n} />);
    // [grok-C] end
    (n.fills ?? []).forEach((p, i) => {
      // [grok-F] begin
      if (p.type === "image") {
        const el = imageFillElement(n, p, i, canvasId);
        if (el) out.push(el);
        return;
      }
      // [grok-F] end
      const pp = paintProps(p, n.w, n.h);
      if (pp) out.push(<Rect key={`f${i}`} width={n.w} height={n.h} cornerRadius={radius} {...pp} />);
      // [grok-B] begin — угловой и ромбический градиент
      else out.push(<GradientFill key={`g${i}`} paint={p} w={n.w} h={n.h} corner={radius} />);
      // [grok-B] end
    });
    (n.strokes ?? []).forEach((s, i) => {
      // [grok-B] begin — стороны рисуются полосами, без поля остаётся контур
      const sides = supportsSideStroke(n.type) ? readSides(s) : null;
      if (sides && s.visible !== false) {
        const fill = rgba(s.color, s.opacity ?? 1);
        for (const b of sideBands(n.w, n.h, sides, s.align)) {
          out.push(<Rect key={`ss${i}${b.side}`} x={b.x} y={b.y} width={Math.max(0, b.w)} height={Math.max(0, b.h)} fill={fill} listening={false} />);
        }
        return;
      }
      // [grok-B] end
      const sp = strokeProps(s);
      if (!sp) return;
      const d = strokeInset(s);
      out.push(
        <Rect key={`s${i}`} x={d} y={d} width={Math.max(0, n.w - 2 * d)} height={Math.max(0, n.h - 2 * d)} cornerRadius={radius} {...sp} listening={false} />,
      );
    });
  } else if (n.type === "ellipse" && ellipseArcActive(n)) { // [grok-A] сектор и кольцо вместо полного эллипса
    out.push(<VectorPath key="arc" n={{ ...n, path: nodeShapePath(n), pathW: n.w, pathH: n.h }} />);
  } else if (n.type === "ellipse") {
    (n.fills ?? []).forEach((p, i) => {
      // [grok-F] begin
      if (p.type === "image") {
        const el = imageFillElement(n, p, i, canvasId);
        if (el) out.push(el);
        return;
      }
      // [grok-F] end
      const pp = paintProps(p, n.w, n.h);
      if (pp) {
        // градиентные точки Konva для эллипса — от центра
        const shift = Object.fromEntries(
          Object.entries(pp).map(([k, v]) =>
            k.endsWith("Point") && v && typeof v === "object" ? [k, { x: (v as { x: number }).x - n.w / 2, y: (v as { y: number }).y - n.h / 2 }] : [k, v],
          ),
        );
        out.push(<Ellipse key={`f${i}`} x={n.w / 2} y={n.h / 2} radiusX={n.w / 2} radiusY={n.h / 2} {...shift} />);
      // [grok-B] begin — угловой и ромбический градиент
      } else out.push(<GradientFill key={`g${i}`} paint={p} w={n.w} h={n.h} ellipse />);
      // [grok-B] end
    });
    (n.strokes ?? []).forEach((s, i) => {
      const sp = strokeProps(s);
      if (!sp) return;
      const d = strokeInset(s);
      out.push(<Ellipse key={`s${i}`} x={n.w / 2} y={n.h / 2} radiusX={Math.max(0, n.w / 2 - d)} radiusY={Math.max(0, n.h / 2 - d)} {...sp} listening={false} />);
    });
  } else if (n.type === "vector" && typeof n.path === "string" && n.path && n.iconBox) {
    // [grok-D] begin — иконки плагинов (iconBox); контуры пера [grok-A] — ниже
    out.push(<VectorPathShape key="vp" n={n} />);
    // [grok-D] end
  } else if (n.type === "vector" && n.path) {
    out.push(<VectorPath key="vp" n={n} />);
  } else if (n.type === "line" || n.type === "arrow" || n.type === "vector") {
    const strokes = n.strokes?.length ? n.strokes : [{ color: "#111111", width: 1, align: "center" as const }];
    strokes.forEach((s, i) => {
      const sp = strokeProps(s);
      if (!sp) return;
      // [grok-C] begin
      const dressed = n.type === "arrow" ? arrowStroke(n.points ?? [], n.startHead, n.endHead, s.width || 1) : null;
      const pts = (dressed ? dressed.shaft : (n.points ?? [])).flatMap((p) => [p.x, p.y]);
      // [grok-C] end
      out.push(<Line key={`s${i}`} points={pts} {...sp} hitStrokeWidth={Math.max(10, s.width)} />);
      // [grok-C] begin
      const color = typeof sp.stroke === "string" ? sp.stroke : "#111111";
      dressed?.heads.forEach((head, hi) => {
        if (head.kind === "dot") out.push(<Ellipse key={`ah${i}-${hi}`} x={head.x} y={head.y} radiusX={head.r} radiusY={head.r} fill={color} listening={false} />);
        else if (head.kind === "triangle") out.push(<Line key={`ah${i}-${hi}`} points={head.points} closed fill={color} listening={false} />);
        else out.push(<Line key={`ah${i}-${hi}`} points={head.points} stroke={color} strokeWidth={s.width || 1} lineCap="round" lineJoin="round" listening={false} />);
      });
      // [grok-C] end
    });
    if (n.type === "line" || n.type === "arrow") out.push(<ArrowHeads key="heads" n={n} />); // [grok-A] наконечники
  } else if (n.type === "text") {
    const base = konvaTextProps(n);
    // [grok-B] begin — пустой fills и цвет стиля рисуются как раньше
    const rows = displayedFills(n);
    const own = Array.isArray(n.fills) && n.fills.length > 0;
    const strokes = n.strokes ?? [];
    if (!own && !strokes.length && rows.length) {
      // [grok-E] begin — обычный текст: шрифт организации, runs, подстановка
      out.push(<FontText key="t" n={n} />);
      // [grok-E] end
    } else if (own || strokes.length) {
      const w = Math.max(1, n.w);
      const h = Math.max(1, n.h);
      (own ? n.fills! : rows).forEach((p, i) => {
        const extra = glyphFill(p, w, h);
        if (extra) out.push(<Text key={`tf${i}`} {...base} {...extra} strokeWidth={0} listening={false} />);
      });
      (n.strokes ?? []).forEach((s, i) => {
        const sp = strokeProps(s);
        if (sp) out.push(<Text key={`ts${i}`} {...base} fillEnabled={false} {...sp} listening={false} />);
      });
    }
    // [grok-B] end
  } else if (n.type === "image") {
    const meta = useAssetMeta(n.assetId);
    const kind = (n as NodeData & { assetKind?: string }).assetKind;
    const asVideo = kind === "video" || isVideoAssetMeta(meta);
    const asGif = !asVideo && (kind === "gif" || isGifAssetMeta(meta));
    out.push(asVideo ? <VideoShape key="vid" n={n} canvasId={canvasId} /> : asGif ? <GifShape key="gif" n={n} canvasId={canvasId} /> : <ImageShape key="img" n={n} canvasId={canvasId} />);
  } else if (n.type === "polygon" || n.type === "star") { // [grok-A] контур фигуры вместо рамки-плейсхолдера
    out.push(<VectorPath key="ps" n={{ ...n, path: nodeShapePath(n), pathW: n.w, pathH: n.h }} />);
  } else if (n.type !== "group" && n.type !== "page" && n.type !== "mask" && n.type !== "boolean") { // [grok-A] маска и boolean без своей рамки
    // типы следующих этапов — плейсхолдер рамкой, чтобы узел был виден и выделялся
    out.push(<Rect key="ph" width={n.w} height={n.h} stroke={rgba("#7C3AED", 0.8)} dash={[4, 4]} strokeWidth={1} />);
  }
  return <>{out}</>;
}

type Props = { n: NodeData; ix: NodeIndex; canvasId: string; editingId: string | null; liftIds?: ReadonlySet<string> };

export const NodeView = memo(function NodeView({ n, ix, canvasId, editingId, liftIds }: Props) {
  if (n.visible === false) return null;
  const kids = childrenOf(ix, n.id).filter((c) => !liftIds?.has(c.id));
  // [grok-B] begin
  const clip = (n.type === "frame" || n.type === "component" || n.type === "instance") && n.clipContent !== false;
  // [grok-B] end
  const needsHit = n.type !== "group" && n.type !== "line" && n.type !== "arrow" && n.type !== "vector" && n.type !== "image";
  return (
    <Group
      id={n.id}
      name="vd-node"
      x={n.x + n.w / 2}
      y={n.y + n.h / 2}
      offsetX={n.w / 2}
      offsetY={n.h / 2}
      rotation={n.rotation || 0}
      opacity={n.opacity ?? 1}
      globalCompositeOperation={n.blendMode && n.blendMode !== "normal" ? (n.blendMode as GlobalCompositeOperation) : undefined}
    >
      {needsHit ? <Rect width={n.w} height={n.h} fill="transparent" name="vd-hit" /> : null}
      <Group opacity={editingId === n.id ? 0 : 1}>
        {/* [grok-B] begin */}
        <EffectStack n={n}>
          {/* [grok-D] begin — коннектор рисуется от текущих рамок */}
          {n.type === "connector" ? (
            <ConnectorShape n={n} ix={ix} />
          ) : n.flipX === true || n.flipY === true ? (
            /* [grok-A] flipX/flipY вокруг центра, внешний Group без scale */
            <Group x={n.w / 2} y={n.h / 2} offsetX={n.w / 2} offsetY={n.h / 2} scaleX={n.flipX === true ? -1 : 1} scaleY={n.flipY === true ? -1 : 1}>
              <Shapes n={n} canvasId={canvasId} />
            </Group>
          ) : (
            <Shapes n={n} canvasId={canvasId} />
          )}
          {/* [grok-D] end */}
        </EffectStack>
        {/* [grok-B] end */}
      </Group>
      {/* [grok-A] begin — маска клипом, boolean — готовый контур без детей */}
      {n.type === "boolean" ? (
        <BooleanShape n={n} ix={ix} />
      ) : n.type === "mask" ? (
        <Group clipFunc={(ctx) => tracePath(ctx, maskOutline(ix, n.id))}>
          {kids.slice(1).map((c) => (
            <NodeView key={c.id} n={c} ix={ix} canvasId={canvasId} editingId={editingId} />
          ))}
        </Group>
      ) : kids.length ? (
        clip ? (
          <Group clipX={0} clipY={0} clipWidth={n.w} clipHeight={n.h}>
            {kids.map((c) => (
              <NodeView key={c.id} n={c} ix={ix} canvasId={canvasId} editingId={editingId} liftIds={liftIds} />
            ))}
          </Group>
        ) : (
          kids.map((c) => <NodeView key={c.id} n={c} ix={ix} canvasId={canvasId} editingId={editingId} liftIds={liftIds} />)
        )
      ) : null}
      {/* [grok-A] end */}
    </Group>
  );
});
