"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { FileChip } from "./PipeTaskPopup";

type Kind = "image" | "video" | "pdf" | "other";

export function mediaKind(f: FileChip): Kind {
  const m = (f.mimeType || "").toLowerCase();
  const n = f.name.toLowerCase();
  if (m.startsWith("image/") || /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/.test(n)) return "image";
  if (m.startsWith("video/") || /\.(mp4|webm|mov|m4v|ogv)$/.test(n)) return "video";
  if (m === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  return "other";
}

function ext(name: string) {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toUpperCase().slice(0, 5) : "FILE";
}

function shortName(name: string, max = 22) {
  if (name.length <= max) return name;
  const i = name.lastIndexOf(".");
  const e = i > 0 ? name.slice(i) : "";
  return name.slice(0, max - e.length - 1) + "…" + e;
}

export function fmtSize(n?: number) {
  if (!n) return "";
  if (n < 1024) return `${n} Б`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} КБ`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} МБ`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} ГБ`;
}

const url = (id: string) => `/api/prod/files/${id}`;

export function PipeMediaThumb({ file, onOpen }: { file: FileChip; onOpen: () => void }) {
  const kind = mediaKind(file);
  const [broken, setBroken] = useState(false);
  const label = `${file.name}${file.size ? ` · ${fmtSize(file.size)}` : ""}`;
  return (
    <div
      className={`pipe-media-thumb is-${kind}`}
      role="button"
      tabIndex={0}
      title={label}
      aria-label={`Открыть ${file.name}`}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}
    >
      {kind === "image" && !broken ? (
        <img src={url(file.id)} alt={file.name} loading="lazy" draggable={false} onError={() => setBroken(true)} />
      ) : kind === "video" ? (
        <>
          <video src={`${url(file.id)}#t=0.1`} muted preload="metadata" playsInline draggable={false} />
          <span className="pipe-media-play">▶</span>
        </>
      ) : (
        <span className="pipe-media-file">
          <span className="pipe-media-icon">{kind === "pdf" ? "📄" : "📎"}</span>
          <span className="pipe-media-fname">{shortName(file.name)}</span>
        </span>
      )}
      {kind !== "image" && <span className="pipe-media-badge">{ext(file.name)}</span>}
      <a
        className="pipe-media-dl"
        href={`${url(file.id)}?download=1`}
        download={file.name}
        title="Скачать"
        aria-label={`Скачать ${file.name}`}
        onClick={(e) => e.stopPropagation()}
        draggable={false}
      >
        ↓
      </a>
    </div>
  );
}

export function PipeMediaLightbox({
  files, id, onChange, onClose,
}: { files: FileChip[]; id: string; onChange: (id: string) => void; onClose: () => void }) {
  const idx = Math.max(0, files.findIndex((f) => f.id === id));
  const file = files[idx];
  const many = files.length > 1;
  const go = (d: number) => { if (many) onChange(files[(idx + d + files.length) % files.length].id); };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); onClose(); }
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowRight") go(1);
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  if (!file || typeof document === "undefined") return null;
  const kind = mediaKind(file);
  return createPortal(
    <div className="pipe-lightbox" role="dialog" aria-modal="true" aria-label={file.name} onClick={onClose}>
      <div className="pipe-lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <span className="pipe-lightbox-name" title={file.name}>
          {file.name}
          {file.size ? <small> · {fmtSize(file.size)}</small> : null}
          {many ? <small> · {idx + 1}/{files.length}</small> : null}
        </span>
        <a href={url(file.id)} target="_blank" rel="noreferrer">Открыть в новой вкладке</a>
        <a href={`${url(file.id)}?download=1`} download={file.name}>Скачать ↓</a>
        <button type="button" aria-label="Закрыть" onClick={onClose}>×</button>
      </div>
      <div className="pipe-lightbox-body" onClick={(e) => e.stopPropagation()}>
        {kind === "image" ? (
          <img src={url(file.id)} alt={file.name} />
        ) : kind === "video" ? (
          <video key={file.id} src={url(file.id)} controls autoPlay playsInline />
        ) : kind === "pdf" ? (
          <iframe src={url(file.id)} title={file.name} />
        ) : (
          <div className="pipe-lightbox-card">
            <div className="pipe-media-icon">📎</div>
            <div>{file.name}</div>
            <a href={`${url(file.id)}?download=1`} download={file.name}>Скачать ↓</a>
          </div>
        )}
      </div>
      {many && (
        <>
          <button type="button" className="pipe-lightbox-nav prev" aria-label="Предыдущий" onClick={(e) => { e.stopPropagation(); go(-1); }}>‹</button>
          <button type="button" className="pipe-lightbox-nav next" aria-label="Следующий" onClick={(e) => { e.stopPropagation(); go(1); }}>›</button>
        </>
      )}
    </div>,
    document.body,
  );
}
