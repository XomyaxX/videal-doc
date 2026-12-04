// Шрифты Excalidraw — только СВОЙ сервер (/excalidraw-assets). В офисе нет внешней сети.
//
// Как Excalidraw 0.18 грузит шрифты (ExcalidrawFontFace.createUrls): для каждого подмножества шрифта
// строит src = [EXCALIDRAW_ASSET_PATH + "fonts/…woff2", https://esm.sh/@excalidraw/excalidraw@<ver>/dist/prod/fonts/…]
// и создаёт `new FontFace(family, "url(local), url(esm.sh)")`. Chromium проверяет CSP для КАЖДОГО url из src
// уже при регистрации FontFace, поэтому даже при живых локальных файлах в Network/консоли висели сотни
// попыток на esm.sh (заблокированных font-src 'self'). Константа fallback в пакете не экспортируется.
//
// Поэтому здесь (модуль импортируется ПЕРВЫМ во всех файлах, где есть "@excalidraw/excalidraw"):
//  1) EXCALIDRAW_ASSET_PATH = <origin>/excalidraw-assets/ — до вычисления модуля Excalidraw;
//  2) FontFace оборачивается: из src убираются url() на CDN (esm.sh/unpkg/jsdelivr), локальный url остаётся;
//  3) fetch на эти CDN (Excalidraw качает шрифты для встраивания в SVG/PNG-экспорт) сразу отклоняется
//     без сетевого запроса — Excalidraw сначала пробует локальный url, CDN был бы только запасным.
declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string | string[];
    __vdExcalidrawOffline?: boolean;
  }
}

export const EXCALIDRAW_ASSET_DIR = "/excalidraw-assets/";
const CDN_RE = /^(?:url\(\s*["']?)?https?:\/\/(?:esm\.sh|unpkg\.com|cdn\.jsdelivr\.net|fastly\.jsdelivr\.net)\//i;

/** Убирает из CSS-списка src ссылки на CDN. Если локальных нет — оставляет как было (не ломаем шрифт). */
export function stripCdnFontSources(source: string): string {
  const parts = source.split(/,\s*(?=url\()/i);
  const kept = parts.filter((p) => !CDN_RE.test(p.trim()));
  return kept.length > 0 && kept.length < parts.length ? kept.join(", ") : source;
}

export function isCdnUrl(url: string): boolean {
  return CDN_RE.test(url);
}

if (typeof window !== "undefined" && !window.__vdExcalidrawOffline) {
  window.__vdExcalidrawOffline = true;
  window.EXCALIDRAW_ASSET_PATH = window.location.origin + EXCALIDRAW_ASSET_DIR;

  const NativeFontFace = window.FontFace;
  if (typeof NativeFontFace === "function") {
    class LocalOnlyFontFace extends NativeFontFace {
      constructor(family: string, source: string | BufferSource, descriptors?: FontFaceDescriptors) {
        super(family, typeof source === "string" ? stripCdnFontSources(source) : source, descriptors);
      }
    }
    window.FontFace = LocalOnlyFontFace as typeof FontFace;
  }

  const nativeFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (isCdnUrl(url)) return Promise.reject(new TypeError("CDN отключён: офисный контур без внешней сети"));
    return nativeFetch(input, init);
  }) as typeof fetch;
}
