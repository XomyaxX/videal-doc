/**
 * Размеры фрейма как в Figma: телефон, планшет, компьютер, часы.
 * Числа — константы, без запросов в сеть. Портрет.
 * «Свой размер» — это когда ширина и высота не совпали ни с одним пунктом.
 */

export const FRAME_PRESET_KEY = "vd-canvas-frame-preset";

export type FramePresetGroup = "Телефон" | "Планшет" | "Компьютер" | "Часы";

export type FramePreset = {
  id: string;
  group: FramePresetGroup;
  label: string;
  w: number;
  h: number;
};

export const FRAME_PRESET_GROUPS: readonly FramePresetGroup[] = ["Телефон", "Планшет", "Компьютер", "Часы"];

export const FRAME_PRESETS: readonly FramePreset[] = [
  { id: "iphone-16", group: "Телефон", label: "iPhone 16", w: 393, h: 852 },
  { id: "iphone-16-pro-max", group: "Телефон", label: "iPhone 16 Pro Max", w: 440, h: 956 },
  { id: "android", group: "Телефон", label: "Android", w: 360, h: 800 },
  { id: "ipad", group: "Планшет", label: "iPad", w: 768, h: 1024 },
  { id: "ipad-pro-11", group: "Планшет", label: "iPad Pro 11", w: 834, h: 1194 },
  { id: "desktop", group: "Компьютер", label: "Desktop", w: 1440, h: 1024 },
  { id: "macbook", group: "Компьютер", label: "MacBook", w: 1512, h: 982 },
  { id: "watch-45", group: "Часы", label: "Apple Watch 45 мм", w: 198, h: 242 },
  { id: "watch-41", group: "Часы", label: "Apple Watch 41 мм", w: 176, h: 215 },
];

export function framePresetById(id: string | null | undefined): FramePreset | null {
  if (!id) return null;
  return FRAME_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** Совпадение после округления до пикселя. Чужой размер — null. */
export function matchFramePreset(w: number, h: number): FramePreset | null {
  const rw = Math.round(w);
  const rh = Math.round(h);
  return FRAME_PRESETS.find((preset) => preset.w === rw && preset.h === rh) ?? null;
}

export function readStoredPresetId(raw: string | null): string | null {
  return framePresetById(raw)?.id ?? null;
}

/** Клик без протягивания. Нет запомненного пресета — прежние 100×100. */
export function clickFrameSize(stored: string | null): { w: number; h: number } {
  const preset = framePresetById(readStoredPresetId(stored));
  return preset ? { w: preset.w, h: preset.h } : { w: 100, h: 100 };
}
