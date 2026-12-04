"use client";

/** Выбор размера фрейма. Свой размер — когда стороны не из списка. */
import {
  FRAME_PRESET_GROUPS,
  FRAME_PRESET_KEY,
  FRAME_PRESETS,
  framePresetById,
  matchFramePreset,
} from "@/lib/canvas-design/view-proto/frame-presets";

export function FramePresetField({
  w,
  h,
  disabled,
  onSize,
}: {
  w: number;
  h: number;
  disabled?: boolean;
  onSize: (w: number, h: number) => void;
}) {
  const shown = matchFramePreset(w, h)?.id ?? "";
  return (
    <label className="mt-1 grid gap-1 text-[length:var(--cv-fs-11)] text-muted">
      Устройство
      <select
        aria-label="Размер фрейма"
        data-testid="frame-preset"
        className="rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)] text-[color:var(--cv-text)]"
        disabled={disabled}
        value={shown}
        onChange={(event) => {
          const preset = framePresetById(event.target.value);
          if (!preset) return;
          try {
            localStorage.setItem(FRAME_PRESET_KEY, preset.id);
          } catch {
            /* браузер мог запретить запись */
          }
          onSize(preset.w, preset.h);
        }}
      >
        <option value="">Свой размер</option>
        {FRAME_PRESET_GROUPS.map((group) => (
          <optgroup key={group} label={group}>
            {FRAME_PRESETS.filter((preset) => preset.group === group).map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label} · {preset.w}×{preset.h}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
