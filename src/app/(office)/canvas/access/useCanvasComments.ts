"use client";

/**
 * Состояние комментариев дизайн-редактора (общий для панели и пинов на холсте). Сервер — источник прав:
 * 403/404 показываются текстом; пока панель открыта — опрос раз в 10 с (сигнал comments-changed сайдкара — позже).
 */
import { postCanvasUpload } from "@/lib/canvas-upload-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CanvasCommentDto } from "@/lib/canvas-comments";
import type { CanvasRole } from "@/lib/canvas-access";
import type { CanvasPerson } from "@/lib/canvas-people";
import { api } from "./client";

export type CommentFilter = "open" | "resolved" | "mine" | "mentions";
export type Thread = { root: CanvasCommentDto; replies: CanvasCommentDto[] };
export type Draft = { x: number; y: number; nodeId: string | null; anchor: "point" | "node"; dx: number; dy: number; pageId: string | null };
export type MentionResult = { notified: string[]; noAccess: CanvasPerson[] };

const RANK: Record<string, number> = { viewer: 1, commenter: 2, editor: 3, owner: 4 };

/**
 * rev — внешний сигнал «комментарии изменились» (мудборд: commentsRev из POST /live): при росте — перечитать сразу.
 */
export function useCanvasComments(canvasId: string, role: CanvasRole, meId: string, rev?: number) {
  const [comments, setComments] = useState<CanvasCommentDto[]>([]);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<CommentFilter>("open");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [prompt, setPrompt] = useState<{ people: CanvasPerson[]; done?: string } | null>(null);
  const loadedRef = useRef(false);

  const canComment = RANK[role] >= RANK.commenter;
  const canAddMembers = RANK[role] >= RANK.editor;

  const reload = useCallback(async () => {
    try {
      const r = await api<{ comments: CanvasCommentDto[] }>(`/api/canvas/${canvasId}/comments`);
      setComments(r.comments);
      loadedRef.current = true;
    } catch (e) {
      setError((e as Error).message);
    }
  }, [canvasId]);

  useEffect(() => {
    void reload();
  }, [reload]);
  const revRef = useRef(rev);
  useEffect(() => {
    if (rev === undefined || rev === revRef.current) return;
    revRef.current = rev;
    void reload();
  }, [rev, reload]);
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => void reload(), 10_000);
    return () => clearInterval(t);
  }, [open, reload]);

  // ?comment=<threadId> из уведомления — открыть панель и тред
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("comment");
    if (id) {
      setOpen(true);
      setActiveId(id);
    }
  }, []);

  const threads = useMemo<Thread[]>(() => {
    const roots = comments.filter((c) => c.threadId === c.id);
    return roots.map((r) => ({ root: r, replies: comments.filter((c) => c.threadId === r.id && c.id !== r.id) }));
  }, [comments]);

  const filtered = useMemo(() => {
    const t = threads.filter((th) => {
      if (filter === "open") return !th.root.resolvedAt;
      if (filter === "resolved") return Boolean(th.root.resolvedAt);
      if (filter === "mine") return [th.root, ...th.replies].some((c) => c.authorId === meId);
      return [th.root, ...th.replies].some((c) => c.mentions.some((m) => m.userId === meId));
    });
    return t.sort((a, b) => (b.replies.at(-1)?.createdAt ?? b.root.createdAt).localeCompare(a.replies.at(-1)?.createdAt ?? a.root.createdAt));
  }, [threads, filter, meId]);

  const handleMentions = (m: MentionResult | null | undefined) => {
    if (m?.noAccess?.length) setPrompt({ people: m.noAccess });
  };

  const submit = useCallback(
    async (input: { body: string; mentions: string[]; files: File[]; threadId?: string; draft?: Draft | null }) => {
      setError("");
      try {
        const d = input.draft;
        const r = await api<{ id: string; threadId: string; comments: CanvasCommentDto[]; mentions: MentionResult }>(`/api/canvas/${canvasId}/comments`, {
          method: "POST",
          body: JSON.stringify({
            body: input.body,
            mentions: input.mentions,
            ...(input.threadId ? { threadId: input.threadId } : {}),
            ...(d ? { x: d.x, y: d.y, nodeId: d.nodeId, anchor: d.anchor, dx: d.dx, dy: d.dy, pageId: d.pageId } : {}),
          }),
        });
        let list = r.comments;
        for (const f of input.files.slice(0, 5)) {
          try {
            const res = await postCanvasUpload(`/api/canvas/${canvasId}/comments/${r.id}/attachments`, f, f.name);
            const j = (await res.json().catch(() => ({}))) as { comments?: CanvasCommentDto[]; error?: string };
            if (!res.ok || !j.comments) throw new Error(j.error || `Вложение не загрузилось (${res.status})`);
            list = j.comments;
          } catch (e) {
            setError(`${f.name}: ${(e as Error).message}`);
          }
        }
        setComments(list);
        setActiveId(r.threadId);
        setDraft(null);
        handleMentions(r.mentions);
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      }
    },
    [canvasId],
  );

  const patch = useCallback(
    async (commentId: string, body: Record<string, unknown>) => {
      setError("");
      try {
        const r = await api<{ comments: CanvasCommentDto[]; mentions: MentionResult | null }>(`/api/canvas/${canvasId}/comments/${commentId}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        setComments(r.comments);
        handleMentions(r.mentions);
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      }
    },
    [canvasId],
  );

  /** «Добавить комментатором?» — тот же POST /members (editor+). Автодоступа нет: только по кнопке. */
  const addCommenters = useCallback(
    async (ids: string[]) => {
      setError("");
      try {
        for (const userId of ids) await api(`/api/canvas/${canvasId}/members`, { method: "POST", body: JSON.stringify({ userId, role: "commenter" }) });
        setPrompt({ people: [], done: ids.length === 1 ? "Добавлен комментатором — уведомление отправлено" : "Добавлены комментаторами — уведомления отправлены" });
        setTimeout(() => setPrompt(null), 3000);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [canvasId],
  );

  /** PLAN §9.2: «Решено» — автор ветки, editor или owner (сервер проверяет так же, canResolveThread). */
  const canResolve = useCallback(
    (root: CanvasCommentDto) => canComment && (RANK[role] >= RANK.editor || (Boolean(root.authorId) && root.authorId === meId)),
    [canComment, role, meId],
  );

  return {
    canvasId, role, meId, canComment, canAddMembers, canResolve,
    comments, threads, filtered, open, setOpen, filter, setFilter, activeId, setActiveId,
    placing, setPlacing, draft, setDraft, error, setError, prompt, setPrompt,
    reload, submit, patch, addCommenters,
    openCount: threads.filter((t) => !t.root.resolvedAt).length,
  };
}

export type CommentsCtl = ReturnType<typeof useCanvasComments>;
