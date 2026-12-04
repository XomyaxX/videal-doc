"use client";

/**
 * Тень и размытие фигуры. Хит-прямоугольник остаётся снаружи кэша.
 * QA P1-4: Konva не рисует shadow* у Group (ни обычной, ни кэшированной) — тени не было вовсе, а кэш по рамке
 * ещё и резал размытие. Теперь тень ставится на сами фигуры узла (Konva рисует её нативно, без обрезки),
 * кэш нужен только для «Размытия слоя» и берётся с полями effectCachePad.
 */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import Konva from "konva";
import { Group, Rect, Shape } from "react-konva";
import { syncShadows } from "@/lib/canvas-design/layout-system/shadow-sync";
import { effectCachePad, layerBlurRadius, plateView, readEffects, shadowView, visibleEffects, type Effect } from "@/lib/canvas-design/layout-system/effects";
import type { NodeData } from "@/lib/canvas-ydoc";

function sig(e: Effect) {
  return `${e.type}:${e.x}:${e.y}:${e.blur}:${e.spread}:${e.color}:${e.opacity ?? ""}`;
}

function InnerShadow({ e, w, h }: { e: Effect; w: number; h: number }) {
  const spread = Math.max(0, e.spread);
  return (
    <Shape
      name="vd-fx-inner"
      listening={false}
      sceneFunc={(ctx) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, Math.max(1, w), Math.max(1, h));
        ctx.clip();
        ctx.shadowColor = shadowView(e).shadowColor;
        ctx.shadowBlur = Math.max(0, e.blur / 2);
        ctx.shadowOffsetX = e.x;
        ctx.shadowOffsetY = e.y;
        ctx.globalAlpha = e.opacity ?? 1;
        ctx.fillStyle = "#000000";
        ctx.beginPath();
        ctx.rect(-w, -h, w * 3, h * 3);
        ctx.rect(spread, spread, Math.max(0, w - spread * 2), Math.max(0, h - spread * 2));
        ctx.fill("evenodd");
        ctx.restore();
      }}
    />
  );
}

export function EffectStack({ n, children }: { n: NodeData; children: ReactNode }) {
  const drops = visibleEffects(n.effects, "drop-shadow");
  const blur = visibleEffects(n.effects, "layer-blur")[0];
  const inners = visibleEffects(n.effects, "inner-shadow");
  const plates = visibleEffects(n.effects, "background-blur");
  const ref = useRef<Konva.Group>(null);
  const cacheOn = Boolean(blur);
  const shadow = drops[0] ? shadowView(drops[0]) : null;
  const shadowSig = drops[0] ? sig(drops[0]) : "";
  const blurRadius = blur ? layerBlurRadius(blur) : 0;
  // QA P1-4: без полей кэш = рамка объекта, и тень/размытие обрезались по ней
  const pad = effectCachePad(n.effects);
  const look = `${n.w}|${n.h}|${n.type}|${String(n.text ?? "")}|${JSON.stringify(n.fills ?? null)}|${JSON.stringify(n.strokes ?? null)}|${JSON.stringify(n.cornerRadius ?? null)}|${drops.map(sig).join(";")}|${blur ? sig(blur) : ""}|${inners.map(sig).join(";")}`;
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    let dead = false;
    let busy = false;
    const apply = () => {
      if (dead || busy) return;
      busy = true;
      try {
        syncShadows(node, shadow);
        if (!cacheOn || n.w < 1 || n.h < 1) {
          node.clearCache();
          node.filters([]);
          return;
        }
        node.filters(blurRadius > 0 ? [Konva.Filters.Blur] : []);
        if (blurRadius > 0) node.blurRadius(blurRadius);
        node.cache({ pixelRatio: 1, offset: pad });
      } finally {
        busy = false;
      }
    };
    apply();
    // Картинка ставится в узел после загрузки, уже без нового рендера EffectStack.
    const kids = node.getChildren() as Konva.Node[];
    for (const child of kids) child.on("imageChange.vdFx", apply);
    // Фигуры, появившиеся позже (текст после загрузки шрифта), получают тень перед следующей отрисовкой слоя.
    const layer = node.getLayer();
    const evt = `beforeDraw.vdFx${node._id}`;
    const late = () => {
      if (!dead && !cacheOn && shadow) syncShadows(node, shadow);
    };
    layer?.on(evt, late);
    return () => {
      dead = true;
      for (const child of kids) child.off(".vdFx");
      layer?.off(evt);
      syncShadows(node, null);
      node.clearCache();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shadow описан shadowSig
  }, [cacheOn, blurRadius, pad, look, shadowSig, n.w, n.h]);
  if (!readEffects(n.effects).some((e) => e.visible !== false)) return children;
  return (
    <>
      {plates.map((e, i) => {
        const spread = Math.max(0, e.spread);
        const plate = plateView(e);
        return <Rect key={`bg${i}`} listening={false} x={-spread} y={-spread} width={n.w + spread * 2} height={n.h + spread * 2} fill={plate.fill} opacity={plate.opacity} />;
      })}
      <Group ref={ref}>
        {children}
        {inners.map((e, i) => (
          <InnerShadow key={`in${i}`} e={e} w={n.w} h={n.h} />
        ))}
      </Group>
    </>
  );
}
