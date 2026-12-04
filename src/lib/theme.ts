// Общие константы темы/интерфейса (без "use client" — импортируется и в серверный layout).
export const THEME_KEY = "vd-theme";
export const DENSITY_KEY = "vd-ui-density";
export const HOME_KEY = "vd-home";
export const MOTION_KEY = "vd-motion";
export const HOME_DONE_KEY = "vd-home-done";
/** Свёрнутая левая панель (десктоп): "collapsed" | нет ключа. Класс vd-sb-collapsed на <html> ставит инлайн-скрипт до отрисовки. */
export const SIDEBAR_KEY = "vd-sidebar";
export const SIDEBAR_CLASS = "vd-sb-collapsed";

export type ThemeMode = "system" | "light" | "dark";
export const HOME_OPTIONS = [
  { value: "/", label: "Главная" },
  { value: "/prod", label: "Производство" },
  { value: "/data", label: "Data" },
  { value: "/chat", label: "Чат" },
  { value: "/calendar", label: "Календарь" },
] as const;

/** Инлайн-скрипт для <head>: тема/плотность/анимации/свёрнутая панель до первой отрисовки + стартовая страница. */
export const themeInitScript = `(function(){try{var L=localStorage,d=document.documentElement;if(!d||!d.classList)return;var t=L.getItem("${THEME_KEY}");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}d.classList.toggle("dark",t==="dark");d.style.colorScheme=t;d.classList.toggle("density-compact",L.getItem("${DENSITY_KEY}")==="compact");d.classList.toggle("motion-reduce",L.getItem("${MOTION_KEY}")==="reduce");d.classList.toggle("${SIDEBAR_CLASS}",L.getItem("${SIDEBAR_KEY}")==="collapsed");var h=L.getItem("${HOME_KEY}");if(location.pathname==="/"&&h&&h!=="/"&&/^\\/(prod|data|chat|calendar)$/.test(h)&&!sessionStorage.getItem("${HOME_DONE_KEY}")){sessionStorage.setItem("${HOME_DONE_KEY}","1");location.replace(h)}}catch(e){}})();`;

export function readThemeMode(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

/** P2-05: <html> может отсутствовать (SSR, document.open, отсоединённый документ) — тогда null, без падения на .classList. */
export function rootElement(): HTMLElement | null {
  if (typeof document === "undefined" || !document) return null;
  return document.documentElement ?? null;
}

export function rootHasClass(cls: string): boolean {
  return rootElement()?.classList?.contains(cls) ?? false;
}

export function toggleRootClass(cls: string, on: boolean): void {
  rootElement()?.classList?.toggle(cls, on);
}

export function applyThemeMode(mode: ThemeMode) {
  const d = rootElement();
  if (!d?.classList) return;
  const t = mode === "system" ? (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light") : mode;
  d.classList.toggle("dark", t === "dark");
  d.style.colorScheme = t;
}

export function saveThemeMode(mode: ThemeMode) {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {}
  document.cookie = `${THEME_KEY}=${mode}; path=/; max-age=31536000; samesite=lax`;
  applyThemeMode(mode);
}
