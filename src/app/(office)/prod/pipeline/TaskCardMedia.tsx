"use client";

import { useEffect, useRef, useState } from "react";

export type MediaFile = { id: string; name: string; mimeType: string };

const IMG_EXT = /\.(jpe?g|png|webp|gif|avif)$/i;
const VID_EXT = /\.(mp4|webm|mov|m4v)$/i;

export function mediaKind(f: MediaFile): "image" | "video" | null {
  const m = (f.mimeType || "").toLowerCase();
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (IMG_EXT.test(f.name || "")) return "image";
  if (VID_EXT.test(f.name || "")) return "video";
  return null;
}

export type PipeTypeKey =
  | "location" | "directing" | "editing" | "props" | "textures" | "characters" | "animation"
  | "vfx" | "2dvfx" | "voice" | "sfx" | "compositing" | "scenario" | "concepts" | "generic";

export const PIPE_TYPE_LABEL: Record<PipeTypeKey, string> = {
  location: "Локации", directing: "Режиссура", editing: "Монтаж", props: "Предметы", textures: "Текстуры",
  characters: "Персонажи", animation: "Анимация", vfx: "Эффекты", "2dvfx": "Рисованные эффекты",
  voice: "Звук", sfx: "Музыка", compositing: "Композитинг", scenario: "Сценарий", concepts: "Концепты",
  generic: "Задача",
};

export function pipeTypeKey(chapterName?: string | null): PipeTypeKey {
  const n = (chapterName || "").toLowerCase().trim();
  if (!n) return "generic";
  if (n.includes("рисован") || /2d.?vfx/.test(n)) return "2dvfx";
  if (n.includes("локац")) return "location";
  if (n.includes("режисс")) return "directing";
  if (n.includes("монтаж")) return "editing";
  if (n.includes("предмет") || n.includes("prop")) return "props";
  if (n.includes("текстур")) return "textures";
  if (n.includes("персонаж")) return "characters";
  if (n.includes("анимац")) return "animation";
  if (n.includes("композит")) return "compositing";
  if (n.includes("музык") || n.includes("sfx") || n.includes("саунд")) return "sfx";
  if (n.includes("звук") || n.includes("voice") || n.includes("озвуч")) return "voice";
  if (n.includes("эффект") || n.includes("vfx")) return "vfx";
  if (n.includes("сценар") || n.includes("script")) return "scenario";
  if (n.includes("концепт")) return "concepts";
  return "generic";
}

const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

function Glyph({ k }: { k: PipeTypeKey }) {
  switch (k) {
    case "location":
      return <><path {...P} d="M3 20l6-10 4 6 3-4 5 8z" /><circle {...P} cx="17" cy="6" r="2" /></>;
    case "directing":
      return <><rect {...P} x="3" y="9" width="18" height="11" rx="1.5" /><path {...P} d="M3 9l3-5 15 0-3 5M9 4l-3 5M15 4l-3 5" /></>;
    case "editing":
      return <><circle {...P} cx="6" cy="6" r="2.5" /><circle {...P} cx="6" cy="18" r="2.5" /><path {...P} d="M8 8l12 10M8 16L20 6" /></>;
    case "characters":
      return <><circle {...P} cx="12" cy="8" r="4" /><path {...P} d="M4 21c1-4.5 4.5-7 8-7s7 2.5 8 7" /></>;
    case "animation":
      return <><circle {...P} cx="7" cy="12" r="3" /><circle {...P} cx="17" cy="12" r="3" strokeDasharray="2 2" /><path {...P} d="M10 12h4" /></>;
    case "vfx":
      return <path {...P} d="M12 2l2.2 6.8H21l-5.5 4 2.1 6.7L12 15.5 6.4 19.5l2.1-6.7L3 8.8h6.8z" />;
    case "2dvfx":
      return <><path {...P} d="M4 20l4-1L19 8l-3-3L5 16z" /><path {...P} d="M18 14l1 2 2 1-2 1-1 2-1-2-2-1 2-1z" /></>;
    case "voice":
      return <><rect {...P} x="9" y="3" width="6" height="11" rx="3" /><path {...P} d="M5 11a7 7 0 0014 0M12 18v3" /></>;
    case "sfx":
      return <><path {...P} d="M9 18V5l11-2v13" /><circle {...P} cx="6.5" cy="18" r="2.5" /><circle {...P} cx="17.5" cy="16" r="2.5" /></>;
    case "compositing":
      return <><rect {...P} x="3" y="3" width="12" height="12" rx="1.5" /><rect {...P} x="9" y="9" width="12" height="12" rx="1.5" /></>;
    case "scenario":
      return <><path {...P} d="M6 3h9l4 4v14H6z" /><path {...P} d="M15 3v4h4M9 12h7M9 16h7" /></>;
    case "concepts":
    case "props":
    case "textures":
      return <><path {...P} d="M12 3a6 6 0 00-3.5 10.9V17h7v-3.1A6 6 0 0012 3z" /><path {...P} d="M9.5 20h5" /></>;
    default:
      return <><rect {...P} x="3" y="5" width="18" height="14" rx="2" /><circle {...P} cx="9" cy="10" r="1.8" /><path {...P} d="M21 16l-5-5-9 8" /></>;
  }
}

export function PipeTypeIcon({ chapterName }: { chapterName?: string | null }) {
  const k = pipeTypeKey(chapterName);
  return (
    <svg className="pipe-type-icon" viewBox="0 0 24 24" width="56" height="56" role="img" aria-label={PIPE_TYPE_LABEL[k]} data-type={k}>
      <Glyph k={k} />
    </svg>
  );
}

const src = (id: string) => `/api/prod/files/${id}`;

export function TaskCardMedia({ files, chapterName, hover }: { files: MediaFile[]; chapterName?: string | null; hover: boolean }) {
  const images = files.filter((f) => mediaKind(f) === "image");
  const videos = files.filter((f) => mediaKind(f) === "video");
  const video = videos[0];
  const slideshow = !video && images.length >= 2;
  const [idx, setIdx] = useState(0);
  const vref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!slideshow || !hover) {
      setIdx(0);
      return;
    }
    const t = window.setInterval(() => setIdx((i) => (i + 1) % images.length), 1500);
    return () => window.clearInterval(t);
  }, [slideshow, hover, images.length]);

  useEffect(() => {
    const v = vref.current;
    if (!v) return;
    if (hover) {
      v.muted = true;
      void v.play().catch(() => {});
    } else {
      v.pause();
      try { v.currentTime = 0; } catch {}
    }
  }, [hover]);

  if (!images.length && !video) {
    return (
      <div className="pipe-taskcard-media is-icon">
        <PipeTypeIcon chapterName={chapterName} />
      </div>
    );
  }

  const showVideo = Boolean(video) && (hover || !images.length);
  return (
    <div className="pipe-taskcard-media">
      {images.length ? (
        <img
          key={images[idx]?.id}
          src={src(images[slideshow ? idx : 0].id)}
          alt=""
          loading="lazy"
          draggable={false}
          className={showVideo ? "is-hidden" : ""}
        />
      ) : null}
      {video ? (
        <video
          ref={vref}
          src={src(video.id) + (images.length ? "" : "#t=0.1")}
          muted
          loop
          playsInline
          preload={images.length ? "none" : "metadata"}
          className={showVideo ? "" : "is-hidden"}
        />
      ) : null}
    </div>
  );
}
