"use client";

/**
 * Версии дизайн-файла. При живом WS — API сайдкара (/canvas-ws/api/versions…: pre-restore снимок → проверка CRM
 * /ws-internal/restore → применение «вперёд» всем подключённым). Без WS — REST CRM: список /api/canvas/:id/versions,
 * восстановление POST …/versions/:vid/restore (тот же принцип «вперёд» + pre-restore), клиент подтянет опросом.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

type V = { id: string; version: number; label: string; kind: string; createdAt: string; authorName?: string };

const KIND: Record<string, string> = { auto: "автоснимок", named: "версия", "pre-restore": "до восстановления" };

function fmt(iso: string) {
  return new Date(iso).toLocaleString("ru-RU", { timeZone: "Asia/Omsk", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + " Омск";
}

export function VersionsPanel(p: { canvasId: string; live: boolean; canEdit: boolean; onClose: () => void; beforeAction: () => Promise<void>; say: (m: string) => void }) {
  const [list, setList] = useState<V[] | null>(null);
  const [busy, setBusy] = useState(false);
  const base = p.live ? `/canvas-ws/api/versions?fileId=${encodeURIComponent(p.canvasId)}` : `/api/canvas/${p.canvasId}/versions`;

  const load = useCallback(async () => {
    const res = await fetch(base, { cache: "no-store" });
    const j = (await res.json().catch(() => ({}))) as { versions?: V[] };
    setList(res.ok ? (j.versions ?? []) : []);
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);
  // фокус — в панель при открытии (UX-смоук P2-09); Esc закрывает, фокус возвращает холсту DesignHost
  const boxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    boxRef.current?.focus();
  }, []);

  async function save() {
    const label = prompt("Название версии", "");
    if (label === null) return;
    setBusy(true);
    await p.beforeAction();
    const res = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: label.trim() || "Версия" }) });
    setBusy(false);
    p.say(res.ok ? "Версия сохранена" : "Версия не сохранилась");
    void load();
  }

  async function restore(v: V) {
    if (!confirm(`Восстановить «${v.label || KIND[v.kind] || "снимок"}» от ${fmt(v.createdAt)}? Текущее состояние сохранится снимком «до восстановления».`)) return;
    setBusy(true);
    await p.beforeAction();
    const res = p.live
      ? await fetch(`/canvas-ws/api/versions/restore?fileId=${encodeURIComponent(p.canvasId)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ versionId: v.id }) })
      : await fetch(`/api/canvas/${p.canvasId}/versions/${v.id}/restore`, { method: "POST" });
    setBusy(false);
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    p.say(res.ok ? (p.live ? "Версия восстановлена у всех участников" : "Версия восстановлена — подтягиваю…") : j.error || "Не удалось восстановить");
    if (res.ok && !p.live) setTimeout(() => location.reload(), 600);
    void load();
  }

  return (
    <div
      ref={boxRef}
      tabIndex={-1}
      role="dialog"
      aria-label="Версии файла"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          p.onClose();
        }
      }}
      className="cv-pop absolute right-3 top-3 z-10 flex max-h-[80%] w-80 flex-col p-0 outline-none"
      data-testid="versions-panel"
    >
      <div className="cv-sec-h mb-0 border-b border-line px-4 py-2">
        <span>Версии {p.live ? "· совместно" : ""}</span>
        <button type="button" aria-label="Закрыть" onClick={p.onClose}>
          <X className="h-4 w-4" />
        </button>
      </div>
      {p.canEdit ? (
        <div className="border-b border-line px-4 py-2">
          <button type="button" className="cv-btn cv-btn-primary cv-btn-sm" disabled={busy} onClick={() => void save()} data-testid="version-save">
            Сохранить версию
          </button>
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto">
        {list === null ? <p className="cv-faint px-4 py-2 text-[length:var(--cv-fs-12)]">Загружаю…</p> : null}
        {list?.length === 0 ? <p className="cv-faint px-4 py-2 text-[length:var(--cv-fs-12)]">Версий пока нет.</p> : null}
        {list?.map((v) => (
          <div key={v.id} className="mx-1 flex items-center gap-2 rounded-[var(--cv-r-2)] px-3 py-1.5 text-[length:var(--cv-fs-12)] hover:bg-paper" data-testid="version-row">
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{v.label || KIND[v.kind] || v.kind}</div>
              <div className="cv-faint cv-num text-[length:var(--cv-fs-11)]">
                {fmt(v.createdAt)} · v{v.version}
                {v.authorName ? ` · ${v.authorName}` : ""}
              </div>
            </div>
            {p.canEdit ? (
              <button type="button" className="vd-canvas-btn" disabled={busy} onClick={() => void restore(v)} data-testid="version-restore">
                Восстановить
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
