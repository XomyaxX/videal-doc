"use client";

// История возвратов архива (аудит) и версии файлов — в блоке «Связанные файлы».
import { useEffect, useState } from "react";
import { History, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui";

type Action = { id: string; archRel: string; targetRel: string; action: string; matchBy: string; oldSha256: string; newSha256: string; versionId: string };
type Run = {
  id: string;
  userName: string;
  archiveName: string;
  archiveSha256: string;
  status: string;
  missingBefore: number | null;
  missingAfter: number | null;
  newMissing: string;
  error: string;
  createdAt: string;
  appliedAt: string | null;
  actions: Action[];
};
type Version = { id: string; rel: string; sha256: string; size: number; createdAt: string; restoredAt: string | null; reason: string };

const STATUS: Record<string, string> = {
  applied: "применён",
  applying: "идёт",
  rolledback: "сбой — откатан",
  failed: "не применён",
  cancelled: "отменён в превью",
};

function when(s: string) {
  return new Date(s).toLocaleString("ru-RU", { timeZone: "Asia/Omsk", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function RestoreHistory({ rel, canWork, refreshKey }: { rel: string; canWork: boolean; refreshKey: number }) {
  const [data, setData] = useState<{ runs: Run[]; versions: Version[] } | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  function load() {
    void fetch(`/api/data/related-restore?p=${encodeURIComponent(rel)}`, { credentials: "same-origin" })
      .then(async (res) => (res.ok ? setData(await res.json()) : null))
      .catch(() => {});
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rel, refreshKey]);

  async function back(v: Version) {
    if (!window.confirm(`Вернуть версию ${v.rel} от ${when(v.createdAt)}? Текущий файл тоже сохранится в версиях.`)) return;
    setBusy(v.id);
    setMsg("");
    try {
      const res = await fetch("/api/data/related-restore", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "version-restore", versionId: v.id }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(j.error || "Не удалось");
      setMsg(`Вернул ${v.rel}. Текущий файл сохранён в версиях.`);
      load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Не удалось");
    } finally {
      setBusy("");
    }
  }

  const runs = data?.runs || [];
  const versions = data?.versions || [];
  if (!runs.length && !versions.length) return null;
  return (
    <div className="mt-4 rounded-xl border border-line bg-paper px-3 py-2" data-testid="restore-history">
      <button type="button" className="flex w-full items-center justify-between text-sm font-semibold text-navy" onClick={() => setOpen(!open)}>
        <span className="flex items-center gap-2">
          <History className="h-4 w-4" />
          История возвратов ({runs.length}) и версии ({versions.length})
        </span>
        <span className="text-xs text-muted">{open ? "свернуть" : "показать"}</span>
      </button>
      {open ? (
        <div className="mt-2 space-y-3 text-sm">
          {msg ? <p className="text-xs text-navy">{msg}</p> : null}
          {runs.map((r) => (
            <div key={r.id} className="rounded-lg border border-line bg-card px-3 py-2">
              <p className="text-navy">
                {when(r.createdAt)} · {r.userName} · {STATUS[r.status] || r.status}
              </p>
              <p className="break-all text-xs text-muted">
                {r.archiveName} · sha256 {r.archiveSha256.slice(0, 16)}… · id {r.id}
                {r.missingBefore !== null ? ` · нет на диске: ${r.missingBefore} → ${r.missingAfter ?? "?"}` : ""}
              </p>
              {r.newMissing ? <p className="text-xs text-warn">Новые «нет на диске»: {r.newMissing.split("\n").join(", ")}</p> : null}
              {r.error && r.status !== "applied" ? <p className="text-xs text-bad">{r.error}</p> : null}
              {r.actions.length ? (
                <ul className="mt-1 space-y-0.5 text-xs">
                  {r.actions.map((a) => (
                    <li key={a.id} className="break-all text-navy">
                      {a.action === "replace" ? "заменил" : "добавил"} {a.targetRel}
                      {a.matchBy === "name" ? " (по имени)" : a.matchBy === "manual" ? " (вручную)" : ""}
                      <span className="text-muted">
                        {" "}
                        · {a.oldSha256 ? `${a.oldSha256.slice(0, 8)} → ` : ""}
                        {a.newSha256.slice(0, 8)}
                        {a.versionId ? ` · версия ${a.versionId}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))}
          {versions.length ? (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Старые версии</p>
              <ul className="divide-y divide-line rounded-lg border border-line bg-card">
                {versions.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                    <span className="break-all text-navy">
                      {v.rel} · {when(v.createdAt)} · sha256 {v.sha256.slice(0, 8)}
                      {v.restoredAt ? ` · возвращали ${when(v.restoredAt)}` : ""}
                    </span>
                    {canWork ? (
                      <Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => void back(v)}>
                        <RotateCcw className="h-3.5 w-3.5" />
                        {busy === v.id ? "Возвращаю…" : "Вернуть эту версию"}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
