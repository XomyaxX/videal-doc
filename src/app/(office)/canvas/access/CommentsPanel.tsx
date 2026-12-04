"use client";

/**
 * Правая панель «Комментарии» (макет 06-comments) вместо инспектора: фильтры Открытые/Решённые/Мои/@мне, треды с
 * привязкой («Слайд 1 · Заголовок»), ответы, подсветка @упоминаний, вложения, «Решено». Свои — «Изменить»/«Удалить»
 * (сервер на чужие отвечает 403). Упомянутые без доступа → «Добавить комментатором?» (editor/owner) или подсказка.
 */
import { useState } from "react";
import { Check, CornerDownRight, Download, Frame, MessageSquarePlus, Pencil, RotateCcw, Trash2, X } from "lucide-react";
import type { CanvasCommentDto } from "@/lib/canvas-comments";
import type { NodeIndex } from "@/lib/canvas-ydoc";
import { Avatar } from "./Avatar";
import { ago, fmtSize } from "./client";
import { fmtOmsk } from "@/lib/canvas-time";
import { Composer } from "./Composer";
import { describeNode } from "./anchor";
import type { CommentFilter, CommentsCtl, Thread } from "./useCanvasComments";
import "./access.css";

function Body({ c }: { c: CanvasCommentDto }) {
  const tags = c.mentions.map((m) => `@${m.name}`).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!tags.length) return <div className="cva-body" data-testid="comment-body">{c.body}</div>;
  const re = new RegExp(`(${tags.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return (
    <div className="cva-body" data-testid="comment-body">
      {c.body.split(re).map((part, i) => (tags.includes(part) ? <span key={i} className="cva-mention">{part}</span> : <span key={i}>{part}</span>))}
    </div>
  );
}

function Message({ c, ctl, reply }: { c: CanvasCommentDto; ctl: CommentsCtl; reply?: boolean }) {
  const [editing, setEditing] = useState(false);
  const own = c.authorId === ctl.meId;
  return (
    <div className={`cva-msg ${reply ? "reply" : ""}`} data-testid={reply ? "comment-reply" : "comment-root"}>
      <Avatar id={c.authorId} name={c.authorName || "Сотрудник"} src={c.authorAvatar} initials={c.authorInitials} size={reply ? "sm" : ""} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="cva-meta">
          <b className="ellipsis">{c.authorName || "Удалённый сотрудник"}</b>
          <span className="faint num" style={{ fontSize: 12 }} title={`${fmtOmsk(c.createdAt)} (Омск)`}>
            {ago(c.createdAt)}
            {c.editedAt ? " · изм." : ""}
          </span>
          {own && ctl.canComment && !editing ? (
            <span style={{ marginLeft: "auto", display: "inline-flex" }}>
              <button type="button" className="cva-icon sm" aria-label="Изменить" title="Изменить" onClick={(e) => (e.stopPropagation(), setEditing(true))} data-testid="comment-edit">
                <Pencil className="i" style={{ width: 14, height: 14 }} />
              </button>
              <button
                type="button"
                className="cva-icon sm"
                aria-label="Удалить"
                title="Удалить"
                onClick={(e) => {
                  e.stopPropagation();
                  if (confirm(reply ? "Удалить ответ?" : "Удалить комментарий вместе с ответами?")) void ctl.patch(c.id, { delete: true });
                }}
                data-testid="comment-delete"
              >
                <Trash2 className="i" style={{ width: 14, height: 14 }} />
              </button>
            </span>
          ) : null}
        </div>
        {editing ? (
          <Composer
            canvasId={ctl.canvasId}
            placeholder="Изменить комментарий"
            initial={c.body}
            autoFocus
            allowFiles={false}
            testid="comment-edit-box"
            onCancel={() => setEditing(false)}
            onSubmit={async (body, mentions) => {
              const ok = await ctl.patch(c.id, { body, mentions });
              if (ok) setEditing(false);
              return ok;
            }}
          />
        ) : (
          <Body c={c} />
        )}
        {c.attachments.map((a) => (
          <a
            key={a.id}
            className="cva-attach"
            href={`/api/canvas/${ctl.canvasId}/comment-files/${a.id}`}
            onClick={(e) => e.stopPropagation()}
            data-testid="comment-attachment"
          >
            {/^image\/(png|jpeg|webp|gif)$/.test(a.mime) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/canvas/${ctl.canvasId}/comment-files/${a.id}?inline=1`} alt="" />
            ) : null}
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="ellipsis" style={{ display: "block", fontWeight: 500 }}>{a.name}</span>
              <span className="faint" style={{ fontSize: 12 }}>{fmtSize(a.size)}</span>
            </span>
            <Download className="i faint" />
          </a>
        ))}
      </div>
    </div>
  );
}

type Describe = (nodeId: string | null) => string;

function ThreadCard({ t, ctl, ix, describe, onJump }: { t: Thread; ctl: CommentsCtl; ix: NodeIndex | null; describe?: Describe; onJump?: (t: Thread) => void }) {
  const active = ctl.activeId === t.root.id;
  const label = describe ? describe(t.root.nodeId) : describeNode(ix, t.root.nodeId);
  return (
    <div
      className={`cva-thread ${active ? "active" : ""} ${t.root.resolvedAt ? "resolved" : ""}`}
      onClick={() => {
        ctl.setActiveId(active ? null : t.root.id);
        if (!active) onJump?.(t);
      }}
      data-testid="comment-thread"
      data-thread={t.root.id}
      aria-expanded={active}
    >
      <Message c={t.root} ctl={ctl} />
      <div style={{ paddingLeft: 34 }}>
        {label ? (
          <div className="cva-anchor">
            <Frame className="i" style={{ width: 12, height: 12 }} /> {label}
          </div>
        ) : null}
        {t.root.resolvedAt ? (
          <span className="cva-badge ok" data-testid="comment-resolved">
            <Check className="i" style={{ width: 12, height: 12 }} /> Решено{t.root.resolvedByName ? ` · ${t.root.resolvedByName}` : ""}
          </span>
        ) : null}
        {!active && t.replies.length ? (
          <div className="faint" style={{ fontSize: 12, marginTop: 4, display: "flex", alignItems: "center", gap: 4 }}>
            <CornerDownRight className="i" style={{ width: 12, height: 12 }} /> {t.replies.length} {t.replies.length === 1 ? "ответ" : t.replies.length < 5 ? "ответа" : "ответов"}
          </div>
        ) : null}
      </div>
      {active ? (
        <div style={{ marginTop: 10 }}>
          {t.replies.map((r) => (
            <Message key={r.id} c={r} ctl={ctl} reply />
          ))}
          {ctl.canResolve(t.root) ? (
            <div style={{ display: "flex", gap: 6, marginTop: 8, paddingLeft: 34 }}>
              <button
                type="button"
                className="cva-btn sm"
                onClick={(e) => {
                  e.stopPropagation();
                  void ctl.patch(t.root.id, { resolved: !t.root.resolvedAt });
                }}
                data-testid="comment-resolve"
              >
                {t.root.resolvedAt ? <RotateCcw className="i" /> : <Check className="i" />} {t.root.resolvedAt ? "Открыть снова" : "Решено"}
              </button>
            </div>
          ) : null}
          {ctl.canComment ? (
            <div style={{ paddingLeft: 20 }}>
              <Composer
                canvasId={ctl.canvasId}
                placeholder="Ответить…"
                testid="comment-reply-box"
                onSubmit={(body, mentions, files) => ctl.submit({ body, mentions, files, threadId: t.root.id })}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const FILTERS: { id: CommentFilter; label: string }[] = [
  { id: "open", label: "Открытые" },
  { id: "resolved", label: "Решённые" },
  { id: "mine", label: "Мои" },
  { id: "mentions", label: "@ мне" },
];

export function CommentsPanel({
  ctl,
  ix,
  onClose,
  describe,
  onJump,
}: {
  ctl: CommentsCtl;
  ix: NodeIndex | null;
  onClose: () => void;
  /** Мудборд: подпись объекта Excalidraw вместо узла дизайна. */
  describe?: Describe;
  /** Мудборд: показать объект/точку пина при раскрытии ветки. */
  onJump?: (t: Thread) => void;
}) {
  return (
    <div className="cv-acc cva-panel" data-testid="comments-panel" role="complementary" aria-label="Комментарии">
      <div className="cva-panel-h">
        <span style={{ flex: 1 }}>Комментарии</span>
        {ctl.canComment ? (
          <button
            type="button"
            className={`cva-icon ${ctl.placing ? "on" : ""}`}
            aria-label="Новый комментарий: кликните по холсту"
            title="Новый комментарий (C) — кликните по холсту"
            aria-pressed={ctl.placing}
            onClick={() => ctl.setPlacing(!ctl.placing)}
            data-testid="comment-new"
          >
            <MessageSquarePlus className="i" />
          </button>
        ) : null}
        <button type="button" className="cva-icon" aria-label="Закрыть комментарии" onClick={onClose} data-testid="comments-close">
          <X className="i" />
        </button>
      </div>
      <div className="cva-chips" role="toolbar" aria-label="Фильтр комментариев">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className="cva-chip" aria-pressed={ctl.filter === f.id} onClick={() => ctl.setFilter(f.id)} data-testid={`comment-filter-${f.id}`}>
            {f.label}
            {f.id === "open" ? <span className="num">{ctl.openCount}</span> : null}
          </button>
        ))}
      </div>
      {ctl.prompt ? (
        <div className="cva-prompt" role="status" data-testid="comment-noaccess-prompt">
          {ctl.prompt.done ? (
            ctl.prompt.done
          ) : (
            <>
              <div style={{ fontWeight: 500 }}>
                {ctl.prompt.people.map((p) => p.name).join(", ")} — нет доступа к холсту, уведомление не отправлено.
              </div>
              {ctl.canAddMembers ? (
                <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <button type="button" className="cva-btn sm primary" onClick={() => void ctl.addCommenters(ctl.prompt!.people.map((p) => p.id))} data-testid="comment-add-commenter">
                    Добавить комментатором
                  </button>
                  <button type="button" className="cva-btn sm ghost" onClick={() => ctl.setPrompt(null)}>
                    Не добавлять
                  </button>
                </div>
              ) : (
                <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                  Добавить участника может редактор или владелец холста.{" "}
                  <button type="button" className="cva-btn sm ghost" onClick={() => ctl.setPrompt(null)}>Понятно</button>
                </div>
              )}
            </>
          )}
        </div>
      ) : null}
      {ctl.error ? (
        <div className="cva-err" role="alert" style={{ margin: "8px 16px 0" }} data-testid="comment-error">
          {ctl.error}
        </div>
      ) : null}
      <div className="cva-threads">
        {ctl.filtered.length === 0 ? (
          <div className="cva-empty" data-testid="comments-empty">
            <MessageSquarePlus className="i" style={{ width: 32, height: 32, margin: "0 auto 8px", display: "block" }} />
            {ctl.filter === "open" ? (ctl.canComment ? "Нажмите «+» и кликните по холсту, чтобы оставить комментарий" : "Открытых комментариев нет") : "Здесь пока пусто"}
          </div>
        ) : (
          ctl.filtered.map((t) => <ThreadCard key={t.root.id} t={t} ctl={ctl} ix={ix} describe={describe} onJump={onJump} />)
        )}
      </div>
    </div>
  );
}
