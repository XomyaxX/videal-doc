"use client";

/**
 * Пины комментариев поверх холста дизайна (макет 06-comments): аватар автора, активный крупнее с кольцом, решённые
 * серые, превью треда по наведению. Режим «новый комментарий» — клик по холсту ставит черновик, привязанный к узлу
 * под курсором (anchor=node, dx/dy в координатах узла) или к точке. Только DOM-оверлей: Konva и документ не трогаются.
 */
import { useEffect, useState } from "react";
import type { NodeIndex } from "@/lib/canvas-ydoc";
import { Avatar } from "./Avatar";
import { ago } from "./client";
import { Composer } from "./Composer";
import { describeNode, localOffset, nodeAt, pinPoint } from "./anchor";
import type { CommentsCtl } from "./useCanvasComments";
import type { CanvasCommentDto } from "@/lib/canvas-comments";
import "./access.css";

type View = { x: number; y: number; scale: number };
type Pt = { x: number; y: number };
type AnchorInput = Pick<CanvasCommentDto, "anchor" | "nodeId" | "dx" | "dy" | "x" | "y">;

/**
 * Привязка пинов к движку: дизайн (узлы Y.Doc, по умолчанию) или мудборд (элементы Excalidraw, boardAnchors).
 * Все координаты — мировые (сцены); на экран переводит view {x, y, scale}.
 */
export type PinAnchors = {
  pin: (c: AnchorInput) => Pt;
  hit: (p: Pt) => string | null;
  offset: (nodeId: string, p: Pt) => { dx: number; dy: number };
  describe: (nodeId: string | null) => string;
  /** Показывать ли ветку на этом холсте/странице. */
  visible: (root: CanvasCommentDto) => boolean;
  pageId: string | null;
};

export function designAnchors(ix: NodeIndex, pageId: string): PinAnchors {
  return {
    pin: (c) => pinPoint(ix, c),
    hit: (p) => nodeAt(ix, pageId, p),
    offset: (id, p) => localOffset(ix, id, p),
    describe: (id) => describeNode(ix, id),
    visible: (r) => !r.pageId || r.pageId === pageId || Boolean(r.nodeId && ix.byId[r.nodeId]),
    pageId,
  };
}

export function CommentLayer({ ctl, ix, pageId, view, anchors }: { ctl: CommentsCtl; ix?: NodeIndex; pageId?: string; view: View; anchors?: PinAnchors }) {
  const [hover, setHover] = useState<string | null>(null);
  const a = anchors ?? designAnchors(ix!, pageId!);
  const toScreen = (p: { x: number; y: number }) => ({ left: p.x * view.scale + view.x, top: p.y * view.scale + view.y });

  useEffect(() => {
    if (!ctl.placing && !ctl.draft) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        ctl.setPlacing(false);
        ctl.setDraft(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ctl]);

  if (!ctl.open && !ctl.placing) return null;
  const pins = ctl.threads.filter((t) => a.visible(t.root));
  return (
    <div
      className={`cva-pins cv-acc ${ctl.placing ? "placing" : ""}`}
      data-testid="comment-layer"
      onMouseDown={(e) => {
        if (!ctl.placing || e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        const w = { x: (e.clientX - r.left - view.x) / view.scale, y: (e.clientY - r.top - view.y) / view.scale };
        const nodeId = a.hit(w);
        const off = nodeId ? a.offset(nodeId, w) : { dx: 0, dy: 0 };
        ctl.setDraft({ x: w.x, y: w.y, nodeId, anchor: nodeId ? "node" : "point", dx: off.dx, dy: off.dy, pageId: a.pageId });
        ctl.setPlacing(false);
        ctl.setOpen(true);
      }}
    >
      {ctl.placing ? <div className="cva-hint">Кликните по холсту, чтобы оставить комментарий · Esc — отмена</div> : null}
      {pins.map((t) => {
        const p = toScreen(a.pin(t.root));
        const active = ctl.activeId === t.root.id;
        return (
          <button
            key={t.root.id}
            type="button"
            className={`cva-pin ${active ? "active" : ""} ${t.root.resolvedAt ? "resolved" : ""}`}
            style={{ left: p.left, top: p.top }}
            aria-label={`Комментарий: ${t.root.authorName}`}
            onMouseEnter={() => setHover(t.root.id)}
            onMouseLeave={() => setHover(null)}
            onClick={() => {
              ctl.setOpen(true);
              ctl.setActiveId(active ? null : t.root.id);
            }}
            data-testid="comment-pin"
          >
            <span className="bubble" style={{ background: undefined }}>
              <Avatar id={t.root.authorId} name={t.root.authorName} src={t.root.authorAvatar} initials={t.root.authorInitials} size={active ? "lg" : ""} />
            </span>
            {hover === t.root.id && !active ? (
              <span className="cva-preview">
                <b>{t.root.authorName}</b> <span className="faint">{ago(t.root.createdAt)}</span>
                <span className="ellipsis" style={{ display: "block" }}>{t.root.body}</span>
                <span className="faint">
                  {t.replies.length ? `${t.replies.length} отв. · ` : ""}
                  {t.root.nodeId ? `привязан к «${a.describe(t.root.nodeId)}»` : "к точке холста"}
                </span>
              </span>
            ) : null}
          </button>
        );
      })}
      {ctl.draft ? (
        (() => {
          const p = toScreen(ctl.draft.anchor === "node" && ctl.draft.nodeId ? a.pin({ ...ctl.draft, nodeId: ctl.draft.nodeId }) : ctl.draft);
          return (
            <div className="cva-draft" style={{ left: p.left + 12, top: p.top - 8 }} data-testid="comment-draft" onMouseDown={(e) => e.stopPropagation()}>
              <div className="cva-anchor" style={{ marginTop: 6 }}>{ctl.draft.nodeId ? a.describe(ctl.draft.nodeId) : "Точка на холсте"}</div>
              <Composer
                canvasId={ctl.canvasId}
                placeholder="Комментарий… @ — упомянуть"
                autoFocus
                testid="comment-new-box"
                onCancel={() => ctl.setDraft(null)}
                onSubmit={(body, mentions, files) => ctl.submit({ body, mentions, files, draft: ctl.draft })}
              />
            </div>
          );
        })()
      ) : null}
    </div>
  );
}
