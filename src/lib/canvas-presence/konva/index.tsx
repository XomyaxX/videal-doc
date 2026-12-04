/**
 * Слой react-konva для дизайна (entry `@videal-doc/canvas-presence/konva`): курсоры (стрелка + плашка имени цветом участника),
 * рамки чужого выделения с подписью, «призраки» живого drag. Рисуется в мировых координатах Stage, толщины/шрифты — делённые на scale.
 * Курсор вне видимой области — стрелка у края (PLAN §9.1).
 */
import type { ReactElement } from "react";
import { Group, Path, Rect, Text } from "react-konva";
import type { Peer } from "../core/types";
import type { Pt } from "../core/interpolate";
import { edgeIndicator, type StageView, type Size } from "../core/viewport";
import { readCvTokens, type CvTokens } from "../core/tokens";
import { labelTextColor } from "../core/color";

/**
 * Стрелка курсора макета 2.1-a (`src/build.py` cursor(): viewBox 18×18, «M2 1.5 L15.5 8.2 L9.2 9.6 L6.4 15.8 Z»),
 * сдвинута так, что острие — в (0,0).
 */
export const CURSOR_PATH = "M0 0 L13.5 6.7 L7.2 8.1 L4.4 14.3 Z";
/** Геометрия плашек по макету (styles.css `.cursor .tag`, `.peer-sel .who`). */
export const CURSOR_TAG = { dx: 12, dy: 14.5, fontSize: 11, fontWeight: 600, padX: 7, padY: 3, lineHeight: 1.4, maxWidth: 180, radius: [10.7, 10.7, 10.7, 4] as number[] };
export const SELECTION_TAG = { fontSize: 10, fontWeight: 600, padX: 6, padY: 2, lineHeight: 1.4, maxWidth: 200, radius: [4, 4, 0, 0] as number[], stroke: 1.5 };

let measureCtx: CanvasRenderingContext2D | null | undefined;
/** Ширина подписи: canvas measureText (браузер), без DOM — оценка 0,6 em на символ. */
export function textWidth(text: string, fontSize: number, weight: number, family: string): number {
  if (measureCtx === undefined) {
    try { measureCtx = (globalThis as { document?: Document }).document?.createElement("canvas").getContext("2d") ?? null; } catch { measureCtx = null; }
  }
  if (measureCtx) { measureCtx.font = `${weight} ${fontSize}px ${family}`; const w = measureCtx.measureText(text).width; if (w > 0) return w; }
  return text.length * fontSize * 0.6;
}

export interface PeerCursorsProps {
  peers: Peer[];
  /** Позиции после интерполяции (useCursorPositions); нет записи — берём peer.cursor. */
  positions?: ReadonlyMap<string | number, Pt>;
  view: StageView;
  size: Size;
  /** Текущая страница — курсоры с другой pageId не рисуем. */
  pageId?: string;
  /** Токены темы (по умолчанию readCvTokens() с documentElement). */
  tokens?: CvTokens;
}

export function PeerCursors({ peers, positions, view, size, pageId, tokens }: PeerCursorsProps) {
  const s = 1 / view.scale;
  const tk = tokens ?? readCvTokens();
  const T = CURSOR_TAG;
  const tagH = Math.round(T.fontSize * T.lineHeight + 2 * T.padY);
  return (
    <Group listening={false} name="cv-peer-cursors">
      {peers.filter((p) => p.cursorVisible && p.cursor && (!pageId || !p.cursor.pageId || p.cursor.pageId === pageId)).map((p) => {
        const w = positions?.get(p.clientId) ?? p.cursor!;
        const scr = { x: w.x * view.scale + view.x, y: w.y * view.scale + view.y };
        const edge = edgeIndicator(scr, size);
        const label = p.user.name || "Участник";
        const tw = Math.min(T.maxWidth, Math.ceil(textWidth(label, T.fontSize, T.fontWeight, tk.fontFamily)) + 2 * T.padX);
        const tagFill = labelTextColor(p.user.color);
        const tag = (x: number, y: number) => (
          <Group x={x} y={y}>
            <Rect width={tw + 4} height={tagH + 4} x={-2} y={-2} cornerRadius={T.radius.map((n) => n + 2)} fill={tk.cursorOutlineDark} />
            <Rect width={tw + 2} height={tagH + 2} x={-1} y={-1} cornerRadius={T.radius.map((n) => n + 1)} fill={tk.cursorOutline} />
            <Rect width={tw} height={tagH} cornerRadius={T.radius} fill={p.user.color} shadowColor="#000000" shadowOpacity={0.45} shadowBlur={4} shadowOffsetY={1} />
            <Text text={label} x={T.padX} y={T.padY} width={tw - 2 * T.padX} height={tagH - 2 * T.padY} lineHeight={T.lineHeight} ellipsis wrap="none"
              fontSize={T.fontSize} fontStyle={String(T.fontWeight)} fontFamily={tk.fontFamily} fill={tagFill} />
          </Group>
        );
        if (edge) {
          const wx = (edge.x - view.x) / view.scale, wy = (edge.y - view.y) / view.scale;
          const right = edge.x > size.w / 2;
          return (
            <Group key={p.clientId} x={wx} y={wy} scaleX={s} scaleY={s} name="cv-peer-cursor-edge" vdPeer={p.user.id}>
              <Path data="M-8 -6 L6 0 L-8 6 Z" fill={p.user.color} stroke={tk.cursorOutlineDark} strokeWidth={2.6} lineJoin="round" rotation={edge.angle} shadowColor="#000000" shadowOpacity={0.5} shadowBlur={4} shadowOffsetY={1} />
              <Path data="M-8 -6 L6 0 L-8 6 Z" fill="transparent" stroke={tk.cursorOutline} strokeWidth={1.15} lineJoin="round" rotation={edge.angle} listening={false} />
              {tag(right ? -12 - tw : 12, -tagH / 2)}
            </Group>
          );
        }
        return (
          <Group key={p.clientId} x={w.x} y={w.y} scaleX={s} scaleY={s} name="cv-peer-cursor" vdPeer={p.user.id}>
            <Path data={CURSOR_PATH} fill={p.user.color} stroke={tk.cursorOutlineDark} strokeWidth={2.6} lineJoin="round" shadowColor="#000000" shadowOpacity={0.55} shadowBlur={4} shadowOffsetY={1} />
            <Path data={CURSOR_PATH} fill="transparent" stroke={tk.cursorOutline} strokeWidth={1.15} lineJoin="round" listening={false} />
            {tag(T.dx, T.dy)}
          </Group>
        );
      })}
    </Group>
  );
}

export interface Bounds { x: number; y: number; w: number; h: number; rotation?: number }
export interface PeerSelectionsProps {
  peers: Peer[];
  /** Абсолютные границы узла в мировых координатах (absBounds из canvas-ydoc). null — узла нет/другая страница. */
  getBounds: (nodeId: string) => Bounds | null;
  view: StageView;
  /** Свой выбор — рамку другого поверх своей не рисуем (необязательно). */
  ownSelection?: readonly string[];
  /** Сдвиг живого drag участника применять к его рамкам (по умолчанию да). */
  followDrag?: boolean;
  tokens?: CvTokens;
}

export function PeerSelections({ peers, getBounds, view, ownSelection, followDrag = true, tokens }: PeerSelectionsProps) {
  const s = 1 / view.scale;
  const tk = tokens ?? readCvTokens();
  const L = SELECTION_TAG;
  const tagH = Math.round(L.fontSize * L.lineHeight + 2 * L.padY);
  const own = new Set(ownSelection ?? []);
  const out: ReactElement[] = [];
  for (const p of peers) {
    const drag = followDrag && p.drag ? p.drag : null;
    const dragSet = new Set(drag?.nodeIds ?? []);
    let labelled = false;
    for (const id of p.selection) {
      const b = getBounds(id);
      if (!b) continue;
      const dx = dragSet.has(id) ? drag!.dx : 0, dy = dragSet.has(id) ? drag!.dy : 0;
      out.push(
        <Rect key={`${p.clientId}:${id}`} x={b.x + dx} y={b.y + dy} width={b.w} height={b.h} rotation={b.rotation ?? 0}
          stroke={p.user.color} strokeWidth={L.stroke * s} dash={own.has(id) ? [4 * s, 3 * s] : undefined} listening={false} name="cv-peer-selection" vdPeer={p.user.id} />,
      );
      if (!labelled) {
        labelled = true;
        const label = p.selection.length + p.selectionMore > 1 ? `${p.user.name} · ${p.selection.length + p.selectionMore}` : p.user.name;
        const tw = Math.min(L.maxWidth, Math.ceil(textWidth(label, L.fontSize, L.fontWeight, tk.fontFamily)) + 2 * L.padX);
        out.push(
          // макет: .peer-sel .who — над рамкой слева, низ плашки касается внешнего края обводки
          <Group key={`${p.clientId}:${id}:label`} x={b.x + dx - (L.stroke / 2) * s} y={b.y + dy - (tagH + L.stroke / 2) * s} scaleX={s} scaleY={s} listening={false} name="cv-peer-selection-label">
            <Rect width={tw} height={tagH} cornerRadius={L.radius} fill={p.user.color} stroke={tk.cursorOutline} strokeWidth={1.15} />
            <Text text={label} x={L.padX} y={L.padY} width={tw - 2 * L.padX} height={tagH - 2 * L.padY} lineHeight={L.lineHeight} ellipsis wrap="none"
              fontSize={L.fontSize} fontStyle={String(L.fontWeight)} fontFamily={tk.fontFamily} fill={labelTextColor(p.user.color)} />
          </Group>,
        );
      }
    }
  }
  return <Group listening={false} name="cv-peer-selections">{out}</Group>;
}
