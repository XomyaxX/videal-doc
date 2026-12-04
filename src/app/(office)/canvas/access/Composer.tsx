"use client";

/**
 * Поле комментария с @упоминаниями (макет 06-comments): «@» + буквы → подсказка сотрудников; у кого нет доступа к
 * холсту — пометка «нет доступа» и подпись «После отправки предложим добавить комментатором». Enter — отправить,
 * Shift+Enter — перенос. Вложения — до 5 файлов (лимит CANVAS_MAX_IMAGE_MB проверяет сервер).
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AtSign, Paperclip, SendHorizontal, X } from "lucide-react";
import type { CanvasPerson } from "@/lib/canvas-people";
import type { CanvasRole } from "@/lib/canvas-access";
import { Avatar } from "./Avatar";
import { api, fmtSize } from "./client";

type Found = CanvasPerson & { access?: CanvasRole | null };

export function Composer({
  canvasId,
  placeholder,
  autoFocus,
  initial = "",
  allowFiles = true,
  onSubmit,
  onCancel,
  testid = "comment-composer",
}: {
  canvasId: string;
  placeholder: string;
  autoFocus?: boolean;
  initial?: string;
  allowFiles?: boolean;
  onSubmit: (body: string, mentions: string[], files: File[]) => Promise<boolean>;
  onCancel?: () => void;
  testid?: string;
}) {
  const [text, setText] = useState(initial);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState<string | null>(null);
  const [found, setFound] = useState<Found[]>([]);
  const [hi, setHi] = useState(0);
  const mentioned = useRef(new Map<string, string>()); // id → «@Имя»
  const ta = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const pendingCaret = useRef<number | null>(null);
  // Каретка после вставки @Имени — сразу после коммита (до следующего нажатия), не в rAF: иначе быстрый ввод перемешивается.
  useLayoutEffect(() => {
    const el = ta.current;
    if (el && pendingCaret.current !== null) {
      el.focus();
      el.setSelectionRange(pendingCaret.current, pendingCaret.current);
      pendingCaret.current = null;
    }
  }, [text]);

  useEffect(() => {
    if (autoFocus) ta.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    if (q === null) {
      setFound([]);
      return;
    }
    const t = setTimeout(() => {
      api<{ people: Found[] }>(`/api/canvas/people?q=${encodeURIComponent(q)}&fileId=${canvasId}`).then(
        (r) => {
          setFound(r.people.slice(0, 6));
          setHi(0);
        },
        () => setFound([]),
      );
    }, 150);
    return () => clearTimeout(t);
  }, [q, canvasId]);

  const detect = (value: string, caret: number) => {
    const m = /(^|\s)@([\p{L}-]{0,30})$/u.exec(value.slice(0, caret));
    setQ(m ? m[2] : null);
  };

  const choose = (p: Found) => {
    const el = ta.current;
    const caret = el?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@([\p{L}-]{0,30})$/u, `@${p.name} `);
    const next = before + text.slice(caret);
    mentioned.current.set(p.id, `@${p.name}`);
    pendingCaret.current = before.length;
    setText(next);
    setQ(null);
  };

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    const ids = [...mentioned.current.entries()].filter(([, tag]) => body.includes(tag)).map(([id]) => id);
    const ok = await onSubmit(body, ids, files);
    setBusy(false);
    if (ok) {
      setText("");
      setFiles([]);
      mentioned.current.clear();
    }
  };

  return (
    <div className="cva-composer" data-testid={testid} onClick={(e) => e.stopPropagation()}>
      <textarea
        ref={ta}
        value={text}
        rows={2}
        placeholder={placeholder}
        aria-label={placeholder}
        data-testid={`${testid}-input`}
        onChange={(e) => {
          setText(e.target.value);
          detect(e.target.value, e.target.selectionStart);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (found.length && q !== null) {
            if (e.key === "ArrowDown") return (e.preventDefault(), setHi((h) => (h + 1) % found.length));
            if (e.key === "ArrowUp") return (e.preventDefault(), setHi((h) => (h - 1 + found.length) % found.length));
            if (e.key === "Enter" || e.key === "Tab") return (e.preventDefault(), choose(found[hi]));
            if (e.key === "Escape") return (e.preventDefault(), setQ(null));
          }
          if (e.key === "Escape" && onCancel) {
            e.preventDefault();
            onCancel();
          } else if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void send();
          }
        }}
      />
      {files.length ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, margin: "4px 0" }}>
          {files.map((f, i) => (
            <span key={i} className="cva-badge">
              {f.name} · {fmtSize(f.size)}
              <button type="button" className="cva-icon sm" style={{ width: 16, height: 16 }} aria-label="Убрать файл" onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                <X className="i" style={{ width: 12, height: 12 }} />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="bar">
        <button
          type="button"
          className="cva-icon sm"
          aria-label="Упомянуть сотрудника"
          title="Упомянуть (@)"
          onClick={() => {
            const next = `${text}${text && !/\s$/.test(text) ? " " : ""}@`;
            setText(next);
            setQ("");
            ta.current?.focus();
          }}
        >
          <AtSign className="i" />
        </button>
        {allowFiles ? (
          <>
            <button type="button" className="cva-icon sm" aria-label="Приложить файл" title="Приложить файл" onClick={() => fileRef.current?.click()} data-testid={`${testid}-attach`}>
              <Paperclip className="i" />
            </button>
            <input
              ref={fileRef}
              type="file"
              hidden
              multiple
              data-testid={`${testid}-file`}
              onChange={(e) => {
                setFiles([...files, ...(e.target.files ?? [])].slice(0, 5));
                e.target.value = "";
              }}
            />
          </>
        ) : null}
        {onCancel ? (
          <button type="button" className="cva-btn ghost sm" style={{ marginLeft: "auto" }} onClick={onCancel}>
            Отмена
          </button>
        ) : null}
        <button type="button" className="cva-send" style={onCancel ? { marginLeft: 4 } : undefined} disabled={!text.trim() || busy} aria-label="Отправить" onClick={() => void send()} data-testid={`${testid}-send`}>
          <SendHorizontal className="i" />
        </button>
      </div>
      {q !== null && found.length ? (
        <div className="cva-pop" role="listbox" style={{ left: 0, right: 0, top: "100%", marginTop: 4 }} data-testid="mention-list">
          <div className="faint" style={{ fontSize: 12, padding: "4px 8px" }}>Упомянуть сотрудника</div>
          {found.map((p, i) => (
            <div
              key={p.id}
              role="option"
              aria-selected={i === hi}
              className="cva-opt-row"
              onMouseEnter={() => setHi(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(p);
              }}
            >
              <Avatar id={p.id} name={p.name} src={p.avatar} initials={p.initials} size="sm" />
              <span className="ellipsis" style={{ flex: 1 }}>{p.name}</span>
              {!p.access ? <span className="faint" style={{ fontSize: 12 }} data-testid="mention-noaccess">нет доступа</span> : null}
            </div>
          ))}
          {found.some((p) => !p.access) ? (
            <div className="faint" style={{ fontSize: 12, padding: "6px 8px 4px", borderTop: "1px solid var(--cv-divider)", marginTop: 4 }}>
              После отправки предложим добавить комментатором
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
