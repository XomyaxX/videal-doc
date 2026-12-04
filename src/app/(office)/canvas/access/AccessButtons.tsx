"use client";

/** Кнопки топбара редактора: «Комментарии» (счётчик открытых) и «Поделиться». Одна точка встраивания в DesignHost. */
import { MessageCircle } from "lucide-react";
import { ShareButton } from "./ShareDialog";
import type { CommentsCtl } from "./useCanvasComments";
import "./access.css";

export function AccessButtons({ ctl, visibility }: { ctl: CommentsCtl; visibility: string }) {
  return (
    <span className="cv-acc" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <button
        type="button"
        className={`cva-icon ${ctl.open ? "on" : ""}`}
        aria-label={`Комментарии (${ctl.openCount} открыт.)`}
        title="Комментарии"
        aria-pressed={ctl.open}
        onClick={() => ctl.setOpen(!ctl.open)}
        data-testid="comments-btn"
        style={{ position: "relative" }}
      >
        <MessageCircle className="i" />
        {ctl.openCount ? (
          <span className="num" style={{ position: "absolute", top: 1, right: 0, fontSize: 9, fontWeight: 700, minWidth: 14, height: 14, borderRadius: 7, background: "var(--cv-accent)", color: "#fff", display: "grid", placeItems: "center", padding: "0 3px" }}>
            {ctl.openCount}
          </span>
        ) : null}
      </button>
      <ShareButton canvasId={ctl.canvasId} visibility={visibility} compact />
    </span>
  );
}
