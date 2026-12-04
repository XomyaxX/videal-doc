"use client";

/**
 * «Убрать фон» в панели выделенного фото (как в Figma). Расчёт — на нашем сервере (воркер сайдкара Холста), фото наружу не уходит.
 * Задачи живут вне компонента (модульный стор): можно снять выделение — по готовности узел всё равно переключится.
 * Переключение — onPatch (LOCAL-транзакция редактора): assetId ← PNG без фона, bgSourceAssetId ← исходник.
 * Ctrl+Z возвращает как было; «Вернуть фон» ставит исходник обратно; realtime разносит правку остальным.
 */
import { useSyncExternalStore } from "react";
import { Undo2, WandSparkles } from "lucide-react";
import type { NodeData } from "@/lib/canvas-ydoc";

type JobView = {
  jobId: string;
  state: "queued" | "running" | "saving" | "done" | "error";
  percent: number;
  stage: string;
  position: number;
  etaMs: number | null;
  result?: { assetId: string; width: number; height: number; sourceAssetId: string; reused: boolean };
  error?: string;
};
type Entry = { nodeId: string; sourceAssetId: string; view: JobView | null; error: string | null };
type Patch = (id: string, p: Partial<NodeData>) => void;

const entries = new Map<string, Entry>(); // nodeId → задача
const listeners = new Set<() => void>();
let version = 0;
const emit = () => {
  version++;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

async function startJob(canvasId: string, n: NodeData, onPatch: Patch, currentAssetId: () => string | undefined) {
  const sourceAssetId = String(n.assetId);
  const e: Entry = { nodeId: n.id, sourceAssetId, view: null, error: null };
  entries.set(n.id, e);
  emit();
  const fail = (msg: string) => {
    e.error = msg;
    e.view = null;
    emit();
    setTimeout(() => {
      if (entries.get(n.id) === e) {
        entries.delete(n.id);
        emit();
      }
    }, 8000);
  };
  try {
    let res = await fetch(`/api/canvas/${canvasId}/remove-bg`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ assetId: sourceAssetId }),
    });
    let v = (await res.json().catch(() => ({}))) as JobView & { error?: string };
    if (!res.ok) return fail(v.error || "Не удалось убрать фон");
    e.view = v;
    emit();
    let wait = 700;
    while (v.state !== "done" && v.state !== "error") {
      await new Promise((r) => setTimeout(r, wait));
      wait = Math.min(1500, wait + 200);
      res = await fetch(`/api/canvas/${canvasId}/remove-bg?job=${encodeURIComponent(v.jobId)}`, { cache: "no-store" });
      const nv = (await res.json().catch(() => ({}))) as JobView & { error?: string };
      if (!res.ok) return fail(nv.error || "Не удалось убрать фон");
      v = nv;
      e.view = v;
      emit();
    }
    if (v.state === "error" || !v.result) return fail(v.error || "Не удалось убрать фон");
    // за время расчёта фото в узле могли заменить — тогда ничего не трогаем
    if (currentAssetId() === sourceAssetId) {
      onPatch(n.id, { assetId: v.result.assetId, bgSourceAssetId: sourceAssetId });
    }
    entries.delete(n.id);
    emit();
  } catch {
    fail("Нет связи с сервером");
  }
}

export function BgRemoveButton({
  canvasId,
  node,
  readOnly,
  onPatch,
  currentAssetId,
}: {
  canvasId: string;
  node: NodeData;
  readOnly: boolean;
  onPatch: Patch;
  /** актуальный assetId узла в документе (на момент готовности) */
  currentAssetId: () => string | undefined;
}) {
  useSyncExternalStore(subscribe, () => version, () => 0);
  const e = entries.get(node.id);
  const removed = typeof node.bgSourceAssetId === "string" && node.bgSourceAssetId !== "";
  const busy = Boolean(e && !e.error);
  if (!node.assetId) return null;
  if (readOnly) return removed ? <p className="text-[length:var(--cv-fs-11)] text-muted">Фон убран</p> : null;
  const pct = e?.view?.percent ?? 1;
  const eta = e?.view?.etaMs != null && e.view.etaMs > 0 ? ` · ~${Math.max(1, Math.round(e.view.etaMs / 1000))} с` : "";
  const label = e?.view ? `${e.view.stage}${e.view.position > 0 ? ` (${e.view.position}-я в очереди)` : ""}` : "Отправляю…";
  return (
    <div className="mt-1.5 flex flex-col gap-1" data-testid="bg-remove-box">
      <div className="flex flex-wrap items-center gap-1">
        {removed ? (
          <button
            type="button"
            className="vd-canvas-btn inline-flex items-center gap-1"
            data-testid="bg-restore"
            title="Поставить исходное фото с фоном (Ctrl+Z тоже работает)"
            onClick={() => onPatch(node.id, { assetId: String(node.bgSourceAssetId), bgSourceAssetId: undefined })}
          >
            <Undo2 className="h-3.5 w-3.5" /> Вернуть фон
          </button>
        ) : (
          <button
            type="button"
            className="vd-canvas-btn inline-flex items-center gap-1"
            data-testid="bg-remove"
            disabled={busy}
            title="Оставить только передний план (человек, лицо, предмет), фон — прозрачный. Считается на нашем сервере."
            onClick={() => void startJob(canvasId, node, onPatch, currentAssetId)}
          >
            <WandSparkles className="h-3.5 w-3.5" /> {busy ? "Убираю фон…" : "Убрать фон"}
          </button>
        )}
      </div>
      {busy ? (
        <div data-testid="bg-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Убрать фон">
          <div className="h-1.5 w-full overflow-hidden rounded bg-[color:var(--cv-bg-sunken,#eef0f3)]">
            <div className="h-full rounded bg-[color:var(--cv-accent,#1f3a8a)] transition-[width] duration-500" style={{ width: `${Math.max(2, pct)}%` }} />
          </div>
          <p className="mt-0.5 text-[length:var(--cv-fs-11)] text-muted" data-testid="bg-progress-text">
            {label} · {pct}%{eta}
          </p>
        </div>
      ) : null}
      {e?.error ? (
        <p className="text-[length:var(--cv-fs-11)] text-[color:var(--cv-danger,#b91c1c)]" data-testid="bg-error" role="alert">
          {e.error}
        </p>
      ) : null}
    </div>
  );
}
