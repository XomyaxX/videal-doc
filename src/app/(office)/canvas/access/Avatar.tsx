"use client";

import { colorFor, initialsOf } from "./client";

export function Avatar({ id, name, src, size = "", initials }: { id: string | null; name: string; src?: string | null; size?: "" | "sm" | "lg"; initials?: string }) {
  return (
    <span className={`cva-av ${size}`} style={{ background: colorFor(id) }} aria-hidden="true" title={name}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
      ) : (
        initials || initialsOf(name)
      )}
    </span>
  );
}
