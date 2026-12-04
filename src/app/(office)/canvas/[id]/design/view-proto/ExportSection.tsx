"use client";

/** Секция «Экспорт»: заголовок и «+», под ним список настроек. */
import { Plus } from "lucide-react";
import type { NodeData } from "@/lib/canvas-ydoc";
import {
  EXPORT_EVENT,
  EXPORT_SCALES,
  defaultExportSetting,
  exportPreview,
  newExportId,
  readExportSettings,
  suggestedSuffix,
  type ExportCommand,
  type ExportFormat,
  type ExportSetting,
} from "@/lib/canvas-design/view-proto/export-spec";
import { isSliceNode } from "@/lib/canvas-design/view-proto/region-tool";
import "./export-section.css";

function requestExport(cmd: ExportCommand) {
  window.dispatchEvent(new CustomEvent(EXPORT_EVENT, { detail: cmd }));
}

const FORMATS: { id: ExportFormat; label: string }[] = [
  { id: "png", label: "PNG" },
  { id: "jpg", label: "JPG" },
  { id: "svg", label: "SVG" },
  { id: "pdf", label: "PDF" },
];

export function ExportSection({
  nodes,
  canEdit,
  onPatch,
  onQuick,
  exportLabel,
}: {
  nodes: NodeData[];
  canEdit: boolean;
  onPatch: (id: string, patch: Partial<NodeData>) => void;
  onQuick: (kind: "png1" | "png2" | "svg" | "pdf") => void;
  exportLabel: string;
}) {
  const one = nodes.length === 1 ? nodes[0] : null;
  const slice = one ? isSliceNode(one) : false;
  const stored = one ? readExportSettings(one.exportSettings) : [];
  const settings = slice && stored.length === 0 ? [defaultExportSetting("slice")] : stored;
  const write = (next: ExportSetting[]) => {
    if (!one || !canEdit) return;
    onPatch(one.id, { exportSettings: next });
  };
  const setRow = (id: string, patch: Partial<ExportSetting>) => write(settings.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  return (
    <div className="cv-sec" data-testid="export-section">
      <div className="cv-sec-h">
        <span>Экспорт</span>
        {canEdit && one ? (
          <button
            type="button"
            className="cv-export-add"
            data-testid="export-add"
            aria-label="Добавить настройку экспорта"
            title="Добавить настройку"
            onClick={() => write([...settings, defaultExportSetting(newExportId())])}
          >
            <Plus />
          </button>
        ) : null}
      </div>
      <p className="mb-1 text-[length:var(--cv-fs-11)] text-muted">{exportLabel}</p>
      {one ? (
        settings.map((s) => {
          const preview = exportPreview(one.name, one.w, one.h, s);
          const hint = suggestedSuffix(s);
          return (
            <div key={s.id} data-testid="export-row">
              <div className="mb-1 flex flex-wrap items-center gap-1">
                <select
                  aria-label="Масштаб"
                  className="w-[4.8rem]"
                  disabled={!canEdit}
                  value={s.constraint === "width" ? "width" : String(s.scale)}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "width") setRow(s.id, { constraint: "width" });
                    else setRow(s.id, { constraint: "scale", scale: Number(v) });
                  }}
                >
                  {EXPORT_SCALES.map((n) => (
                    <option key={n} value={String(n)}>
                      {n}×
                    </option>
                  ))}
                  <option value="width">Ширина</option>
                </select>
                {s.constraint === "width" ? (
                  <input
                    aria-label="Ширина"
                    className="w-16"
                    inputMode="numeric"
                    disabled={!canEdit}
                    value={String(s.width)}
                    onChange={(e) => setRow(s.id, { width: Math.max(1, Math.round(Number(e.target.value.replace(",", ".")) || 1)) })}
                    onKeyDown={(e) => e.stopPropagation()}
                  />
                ) : null}
                <input
                  aria-label="Суффикс файла"
                  className="min-w-0 w-16 flex-1"
                  placeholder={hint || "суффикс"}
                  title={hint ? `Пусто — к имени добавится ${hint}` : "Хвост имени, например @2x"}
                  disabled={!canEdit}
                  value={s.suffix}
                  onChange={(e) => setRow(s.id, { suffix: e.target.value })}
                  onKeyDown={(e) => e.stopPropagation()}
                />
                <select
                  aria-label="Формат"
                  className="w-16"
                  disabled={!canEdit}
                  value={s.format}
                  onChange={(e) => setRow(s.id, { format: e.target.value as ExportFormat })}
                >
                  {FORMATS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
                {canEdit && !(slice && settings.length === 1) ? (
                  <button type="button" className="vd-canvas-btn" aria-label="Удалить настройку экспорта" onClick={() => write(settings.filter((x) => x.id !== s.id))}>
                    ×
                  </button>
                ) : null}
              </div>
              <p className="cv-export-preview" data-testid="export-preview">
                {preview.fileName} · {preview.width} × {preview.height}
              </p>
            </div>
          );
        })
      ) : nodes.length > 1 ? (
        <p className="mb-1 text-[length:var(--cv-fs-11)] text-muted">У каждого объекта свои настройки. Несколько файлов соберутся в ZIP.</p>
      ) : (
        <p className="mb-1 text-[length:var(--cv-fs-11)] text-muted">Ничего не выделено — экспортируются фреймы страницы и срезы.</p>
      )}
      <div className="flex flex-wrap gap-1">
        <button type="button" className="vd-canvas-btn" data-testid="export-run" title="Ctrl+Shift+E" onClick={() => requestExport("settings")}>
          Экспортировать
        </button>
        <button type="button" className="vd-canvas-btn" data-testid="copy-png" onClick={() => requestExport("copy-png")}>
          Копировать PNG
        </button>
        <button type="button" className="vd-canvas-btn" data-testid="copy-svg" onClick={() => requestExport("copy-svg")}>
          Копировать SVG
        </button>
      </div>
      <p className="mb-1 mt-2 text-[length:var(--cv-fs-11)] text-muted">Быстро, одним файлом</p>
      <div className="flex flex-wrap gap-1">
        <button type="button" className="vd-canvas-btn" onClick={() => onQuick("png1")} data-testid="export-png1">
          PNG ×1
        </button>
        <button type="button" className="vd-canvas-btn" onClick={() => onQuick("png2")} data-testid="export-png2">
          PNG ×2
        </button>
        <button type="button" className="vd-canvas-btn" onClick={() => onQuick("svg")} data-testid="export-svg">
          SVG
        </button>
        <button type="button" className="vd-canvas-btn" onClick={() => onQuick("pdf")} data-testid="export-pdf" title="PDF: страница на каждый фрейм">
          PDF
        </button>
      </div>
    </div>
  );
}
