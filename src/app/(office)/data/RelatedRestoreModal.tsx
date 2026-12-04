"use client";

// Возврат архива «Связанных файлов» v2: загрузка → превью (ничего не пишется) → выбор → «Применить» → отчёт.
import { useEffect, useMemo, useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import { Button, ErrorText } from "@/components/ui";
import { ProgressBar } from "@/components/ProgressBar";
import { uploadDataFile } from "@/lib/data-upload";
import type { RestoreAction, RestoreRow } from "@/lib/restore-v2/match";

function formatBytes(n: number) {
  if (n < 1024) return `${n} Б`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} КБ`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} МБ`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} ГБ`;
}

type Preview = {
  sessionId: string;
  runId: string;
  rootRel: string;
  archive: { name: string; sha256: string; size: number; files: number };
  manifest: boolean;
  rows: RestoreRow[];
  warnings: string[];
};

type Job = {
  runId: string;
  status: "applying" | "applied" | "rolledback" | "failed";
  phase: string;
  index: number;
  total: number;
  error?: string;
  result?: {
    applied: { archRel: string; target: string; kind: string; match: string; oldSha256: string; newSha256: string; versionId: string }[];
    relinked: { target: string; edits: number; unresolved: string[] }[];
    missingBefore: number | null;
    missingAfter: number | null;
    newMissing: string[];
    warnings: string[];
  };
};

const ACTION_LABEL: Record<RestoreAction, string> = {
  replace: "заменит",
  add: "добавит",
  unchanged: "без изменений",
  conflict: "конфликт",
  rejected: "вне Data (отклонено)",
  denied: "нет права записи",
};

const ACTION_CLASS: Record<RestoreAction, string> = {
  replace: "bg-[var(--wait-bg)] text-navy",
  add: "bg-[var(--ok-bg)] text-ok",
  unchanged: "bg-paper text-muted",
  conflict: "bg-[var(--warn-bg)] text-warn",
  rejected: "bg-[var(--bad-bg)] text-bad",
  denied: "bg-[var(--bad-bg)] text-bad",
};

type Choice = { apply: boolean; target?: string; addDir?: string };

export function RelatedRestoreModal({ rootRel, onClose, onDone }: { rootRel: string; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [pct, setPct] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [choice, setChoice] = useState<Record<string, Choice>>({});
  const [job, setJob] = useState<Job | null>(null);
  const [showSame, setShowSame] = useState(false);
  const pollRef = useRef<number | null>(null);

  const applying = job?.status === "applying";

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy && !applying) void close();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => () => {
    if (pollRef.current) window.clearTimeout(pollRef.current);
  }, []);

  async function close() {
    if (preview && !job) {
      void fetch("/api/data/related-restore", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "cancel", sessionId: preview.sessionId }),
      }).catch(() => {});
    }
    onClose();
  }

  function take(list: File[]) {
    const next = list.find((f) => f && f.size > 0);
    if (!next) return;
    setFile(next);
    setError("");
    setPreview(null);
    setJob(null);
    setPct(0);
  }

  async function runPreview() {
    if (!file || busy) return;
    if (!/\.zip$/i.test(file.name)) {
      setError("Нужен zip (например, скачанный кнопкой «Скачать всё связанное»)");
      return;
    }
    setBusy(true);
    setError("");
    setPct(1);
    try {
      const last = (await uploadDataFile({
        file,
        fileName: file.name,
        extra: { relatedRestore: "1", rootRel },
        onProgress: (n) => setPct(n),
      })) as unknown as Preview & { error?: string };
      if (!last.sessionId) throw new Error(last.error || "Не удалось разобрать архив");
      setPreview(last);
      const init: Record<string, Choice> = {};
      for (const r of last.rows) init[r.id] = { apply: r.checked };
      setChoice(init);
      setPct(100);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось разобрать архив");
    } finally {
      setBusy(false);
    }
  }

  function poll(runId: string) {
    void fetch(`/api/data/related-restore?run=${encodeURIComponent(runId)}`, { credentials: "same-origin" })
      .then((res) => res.json())
      .then((j: Job) => {
        setJob(j);
        if (j.status === "applying") pollRef.current = window.setTimeout(() => poll(runId), 1500);
        else onDone();
      })
      .catch(() => {
        pollRef.current = window.setTimeout(() => poll(runId), 3000);
      });
  }

  async function apply() {
    if (!preview || busy) return;
    setBusy(true);
    setError("");
    try {
      const picks = preview.rows.map((r) => ({ id: r.id, ...choice[r.id] }));
      const res = await fetch("/api/data/related-restore", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "apply", sessionId: preview.sessionId, picks }),
      });
      const data = (await res.json().catch(() => ({}))) as { runId?: string; error?: string };
      if (!res.ok || !data.runId) throw new Error(data.error || "Не удалось применить");
      setJob({ runId: data.runId, status: "applying", phase: "Начинаю", index: 0, total: 0 });
      poll(data.runId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось применить");
    } finally {
      setBusy(false);
    }
  }

  const rows = useMemo(() => preview?.rows || [], [preview]);
  const counts = useMemo(() => {
    const c: Record<RestoreAction, number> = { replace: 0, add: 0, unchanged: 0, conflict: 0, rejected: 0, denied: 0 };
    for (const r of rows) c[r.action] += 1;
    return c;
  }, [rows]);
  const visible = rows.filter((r) => showSame || r.action !== "unchanged");
  const selected = rows.filter((r) => choice[r.id]?.apply && r.action !== "unchanged" && r.action !== "rejected" && r.action !== "denied");
  const unresolved = selected.filter((r) => r.action === "conflict" && !choice[r.id]?.target && choice[r.id]?.addDir === undefined);
  const canApply = Boolean(preview) && !job && selected.length > 0 && unresolved.length === 0;

  function set(id: string, patch: Partial<Choice>) {
    setChoice((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-navy/50 p-0 sm:items-center sm:p-4"
      onClick={() => {
        if (!busy && !applying) void close();
      }}
    >
      <div
        className="flex max-h-[94vh] w-full flex-col rounded-t-3xl bg-card shadow-[var(--shadow)] sm:max-w-4xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="restore-modal"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="font-serif text-2xl text-navy">Вернуть архив связанных</p>
            <p className="mt-1 text-sm text-muted">
              Сначала покажу, что изменится. На диск студии ничего не пишется, пока вы не нажмёте «Применить». Старые версии
              заменяемых файлов сохраняются.
            </p>
          </div>
          <button
            type="button"
            className="rounded-lg p-1 text-muted hover:bg-paper-2 hover:text-navy disabled:opacity-40"
            disabled={busy || applying}
            onClick={() => void close()}
            aria-label="Закрыть"
          >
            <X size={20} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <ErrorText>{error}</ErrorText>

          {!preview ? (
            <>
              <label
                className="dropzone mb-4 mt-2 flex min-h-[120px] cursor-pointer flex-col items-center justify-center px-4 text-center"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  take([...e.dataTransfer.files]);
                }}
              >
                <Upload className="mb-2 text-gold" size={28} />
                <div className="font-serif text-xl text-navy">Перетащите zip сюда</div>
                <p className="mt-1 text-sm text-muted">
                  Архив «Скачать всё связанное» или свой zip с ригами: файлы с путями — на свои места, файлы в корне — по имени.
                </p>
                <input
                  type="file"
                  accept=".zip,application/zip"
                  className="mt-3 max-w-full"
                  onChange={(e) => {
                    take([...(e.target.files || [])]);
                    e.target.value = "";
                  }}
                />
              </label>
              {file ? (
                <p className="mb-3 text-sm text-navy">
                  {file.name} · {formatBytes(file.size)}
                </p>
              ) : null}
              {busy ? <ProgressBar value={pct} label={pct >= 99 ? "Разбираю архив, считаю хеши…" : "Загружаю"} hint={file ? formatBytes(file.size) : ""} size="lg" /> : null}
            </>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2 text-sm" data-testid="restore-summary">
                <span className="text-navy">
                  {preview.archive.name} · {formatBytes(preview.archive.size)} · sha256 {preview.archive.sha256.slice(0, 12)}…
                </span>
                {(Object.keys(counts) as RestoreAction[]).map((a) =>
                  counts[a] ? (
                    <span key={a} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ACTION_CLASS[a]}`}>
                      {ACTION_LABEL[a]}: {counts[a]}
                    </span>
                  ) : null,
                )}
              </div>
              {preview.warnings.map((w) => (
                <p key={w} className="mb-2 text-xs text-warn">
                  {w}
                </p>
              ))}
              {counts.unchanged ? (
                <label className="mb-2 flex items-center gap-2 text-xs text-muted">
                  <input type="checkbox" checked={showSame} onChange={(e) => setShowSame(e.target.checked)} />
                  Показать файлы без изменений ({counts.unchanged})
                </label>
              ) : null}
              {!visible.length ? (
                <p className="rounded-xl border border-line bg-paper px-3 py-3 text-sm text-navy" data-testid="restore-all-same">
                  Всё без изменений — возвращать нечего.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-line">
                  <table className="w-full text-left text-sm" data-testid="restore-table">
                    <thead className="bg-paper text-xs uppercase tracking-wide text-muted">
                      <tr>
                        <th className="px-2 py-2">✓</th>
                        <th className="px-2 py-2">Файл в архиве</th>
                        <th className="px-2 py-2">Действие</th>
                        <th className="px-2 py-2">Куда на сервере</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {visible.map((r) => {
                        const c = choice[r.id] || { apply: false };
                        const locked = r.action === "unchanged" || r.action === "rejected" || r.action === "denied" || Boolean(job);
                        return (
                          <tr key={r.id} className="align-top" data-action={r.action}>
                            <td className="px-2 py-2">
                              <input
                                type="checkbox"
                                checked={Boolean(c.apply) && !locked}
                                disabled={locked}
                                onChange={(e) => set(r.id, { apply: e.target.checked })}
                                aria-label={`Применить ${r.archRel}`}
                              />
                            </td>
                            <td className="max-w-[260px] break-all px-2 py-2 text-navy">
                              {r.archRel}
                              <span className="block text-xs text-muted">{formatBytes(r.size)}</span>
                            </td>
                            <td className="px-2 py-2">
                              <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${ACTION_CLASS[r.action]}`}>
                                {ACTION_LABEL[r.action]}
                              </span>
                              {r.match === "name" ? (
                                <span className="ml-1 whitespace-nowrap rounded-full border border-line px-2 py-0.5 text-xs text-navy">по имени</span>
                              ) : null}
                              {r.global ? <span className="ml-1 text-xs text-muted">Global</span> : null}
                              {r.note ? <span className="mt-1 block text-xs text-muted">{r.note}</span> : null}
                            </td>
                            <td className="max-w-[320px] break-all px-2 py-2 text-navy">
                              {r.action === "conflict" ? (
                                <div className="space-y-1">
                                  <select
                                    className="w-full rounded-lg border border-line bg-card px-2 py-1 text-sm text-navy"
                                    value={c.addDir !== undefined ? "__add__" : c.target || ""}
                                    disabled={Boolean(job)}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      if (v === "__add__") set(r.id, { apply: true, target: undefined, addDir: "" });
                                      else if (v) set(r.id, { apply: true, target: v, addDir: undefined });
                                      else set(r.id, { apply: false, target: undefined, addDir: undefined });
                                    }}
                                    aria-label={`Цель для ${r.archRel}`}
                                  >
                                    <option value="">— выберите, что заменить —</option>
                                    {(r.candidates || []).map((t) => (
                                      <option key={t} value={t}>
                                        заменить {t}
                                      </option>
                                    ))}
                                    <option value="__add__">добавить как новый в папку…</option>
                                  </select>
                                  {c.addDir !== undefined ? (
                                    <input
                                      className="w-full rounded-lg border border-line bg-card px-2 py-1 text-sm text-navy"
                                      placeholder="Папка в Data, например Library/3D/Characters/Vanya/New"
                                      value={c.addDir}
                                      onChange={(e) => set(r.id, { addDir: e.target.value })}
                                    />
                                  ) : null}
                                </div>
                              ) : r.action === "rejected" ? (
                                <span className="text-muted">—</span>
                              ) : r.action === "add" && !job ? (
                                c.addDir !== undefined ? (
                                  <div className="space-y-1">
                                    <input
                                      className="w-full rounded-lg border border-line bg-card px-2 py-1 text-sm text-navy"
                                      placeholder="Папка в Data"
                                      value={c.addDir}
                                      onChange={(e) => set(r.id, { addDir: e.target.value })}
                                      aria-label={`Папка для ${r.archRel}`}
                                    />
                                    <button type="button" className="text-xs text-muted underline" onClick={() => set(r.id, { addDir: undefined })}>
                                      как предложено: {r.target}
                                    </button>
                                  </div>
                                ) : (
                                  <span>
                                    {r.target}{" "}
                                    <button
                                      type="button"
                                      className="whitespace-nowrap text-xs text-muted underline"
                                      onClick={() => set(r.id, { addDir: r.target.includes("/") ? r.target.slice(0, r.target.lastIndexOf("/")) : "" })}
                                    >
                                      другая папка
                                    </button>
                                  </span>
                                )
                              ) : (
                                r.target
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {unresolved.length ? (
                <p className="mt-2 text-xs text-warn">Конфликтов без выбора: {unresolved.length}. Выберите цель или снимите галочку.</p>
              ) : null}
              {job ? (
                <div className="mt-4 space-y-2 text-sm" data-testid="restore-job">
                  {job.status === "applying" ? (
                    <ProgressBar value={job.total ? Math.round((job.index / job.total) * 100) : 5} label={job.phase} hint={job.total ? `${job.index} из ${job.total}` : ""} size="lg" />
                  ) : null}
                  {job.status === "applied" && job.result ? (
                    <div className="rounded-xl border border-line bg-paper px-3 py-3 text-navy" data-testid="restore-done">
                      <p className="font-semibold text-ok">
                        Готово: заменено {job.result.applied.filter((a) => a.kind === "replace").length}, добавлено{" "}
                        {job.result.applied.filter((a) => a.kind === "add").length}. Старые версии сохранены.
                      </p>
                      <p className="mt-1">
                        Связи обновлены. Нет на диске: до {job.result.missingBefore ?? "?"} → после {job.result.missingAfter ?? "?"}
                        {job.result.newMissing.length ? (
                          <span className="text-warn"> · новых: {job.result.newMissing.length} ({job.result.newMissing.slice(0, 5).join(", ")})</span>
                        ) : (
                          <span className="text-ok"> · новых нет</span>
                        )}
                      </p>
                      {job.result.relinked.filter((r) => r.edits).map((r) => (
                        <p key={r.target} className="mt-1 text-xs text-muted">
                          {r.target}: перепривязано путей {r.edits}
                        </p>
                      ))}
                      {job.result.warnings.map((w) => (
                        <p key={w} className="mt-1 text-xs text-warn">
                          {w}
                        </p>
                      ))}
                    </div>
                  ) : null}
                  {job.status === "rolledback" || job.status === "failed" ? (
                    <p className="rounded-xl bg-[var(--bad-bg)] px-3 py-2 text-bad" data-testid="restore-failed">
                      {job.status === "rolledback" ? "Сбой — всё откатил, на диске как было. " : "Не применено. "}
                      {job.error}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          {job && job.status !== "applying" ? (
            <Button type="button" onClick={onClose}>
              Готово
            </Button>
          ) : preview ? (
            <>
              <Button type="button" variant="ghost" disabled={busy || applying} onClick={() => void close()}>
                Отмена
              </Button>
              <Button type="button" disabled={!canApply || busy} onClick={() => void apply()} data-testid="restore-apply">
                {applying ? "Применяю…" : `Применить (${selected.length})`}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void close()}>
                Отмена
              </Button>
              <Button type="button" disabled={busy || !file} onClick={() => void runPreview()} data-testid="restore-preview">
                {busy ? "Разбираю…" : "Показать, что изменится"}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
