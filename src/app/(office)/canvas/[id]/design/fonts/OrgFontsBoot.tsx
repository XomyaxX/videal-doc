"use client";

import { useSyncExternalStore } from "react";
import { bindCanvasFontHost, bootOrgFonts, fontVersion, subscribeFonts } from "./fontStatus";

/** Список шрифтов организации: при открытии холста и после загрузки. Запрос один на id. */
export function useOrgFontsBoot(canvasId: string) {
  bindCanvasFontHost(canvasId);
  bootOrgFonts(canvasId);
  useSyncExternalStore(subscribeFonts, fontVersion, fontVersion);
}
