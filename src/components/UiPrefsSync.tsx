"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { HOME_DONE_KEY, HOME_KEY, THEME_KEY, applyThemeMode, readThemeMode } from "@/lib/theme";

/** Следит за системной темой (режим «Система») и делает стартовый редирект после логина (клиентская навигация). */
export function UiPrefsSync() {
  const path = usePathname();
  const router = useRouter();

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (readThemeMode() === "system") applyThemeMode("system");
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_KEY) applyThemeMode(readThemeMode());
    };
    mq.addEventListener("change", onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      mq.removeEventListener("change", onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    if (path !== "/") return;
    try {
      const h = localStorage.getItem(HOME_KEY);
      if (!h || h === "/" || !/^\/(prod|data|chat|calendar)$/.test(h)) return;
      if (sessionStorage.getItem(HOME_DONE_KEY)) return;
      sessionStorage.setItem(HOME_DONE_KEY, "1");
      router.replace(h);
    } catch {}
  }, [path, router]);

  return null;
}
