import type { NextConfig } from "next";

const nextConfig = {
  serverExternalPackages: [
    "@prisma/client", "@react-pdf/renderer", "jimp", "exceljs", "nodemailer", "web-push",
    // Холст, этап 2: пакет export-import (INTEGRATION.md §3) — нативные модули и jsdom не бандлим.
    "@videal-doc/canvas-export-import", "@resvg/resvg-js", "@napi-rs/canvas", "jsdom", "jspdf", "svg2pdf.js", "pdfjs-dist",
    // yjs — один экземпляр с пакетом (иначе «Yjs was already imported» и сломанные instanceof Y.Text между копиями).
    "yjs", "lib0", "y-protocols",
    // Холст 2.1b: конвейер ассетов — worker_threads-файл HEIC и WASM libheif не бандлим (assets-pipeline INTEGRATION §2).
    "@videal-doc/canvas-assets", "@videal-doc/canvas-fonts", "libheif-js", "dompurify",
    // [grok-E] begin — fontkit читает name/OS2, в клиентский бандл не кладём
    "fontkit",
    // [grok-E] end
  ],
  outputFileTracingIncludes: {
    "/api/canvas/**": [
      "./src/fonts/*.ttf",
      "./node_modules/@videal-doc/canvas-export-import/dist/**",
      "./node_modules/@resvg/resvg-js-*/*.node",
      "./node_modules/@napi-rs/canvas-*/*.node",
      "./node_modules/pdfjs-dist/legacy/build/**",
      "./node_modules/pdfjs-dist/standard_fonts/**",
      "./node_modules/pdfjs-dist/cmaps/**",
      "./node_modules/@videal-doc/canvas-assets/dist/**",
      "./node_modules/libheif-js/wasm-bundle.js",
      "./node_modules/libheif-js/libheif-wasm/libheif-bundle.js",
      "./node_modules/@videal-doc/canvas-fonts/ttf/**",
      "./node_modules/@videal-doc/canvas-fonts/fonts.json",
      // [grok-E] begin
      "./node_modules/fontkit/dist/**",
      "./node_modules/@fontsource/*/files/*cyrillic*.woff",
      "./node_modules/@fontsource/*/files/*cyrillic*.woff2",
      "./node_modules/@fontsource/*/files/*latin*.woff",
      "./node_modules/@fontsource/*/files/*latin*.woff2",
      // [grok-E] end
    ],
  },
  outputFileTracingExcludes: {
    "*": [
      "./data/**",
      "./data/files/**",
      "/srv/samba/**",
      "/srv/samba/share/**",
      "./.wave-a/**",
      "./.next.bak/**",
      "./.next.prev/**",
    ],
  },
  experimental: {
    proxyClientMaxBodySize: "5gb",
    serverActions: { bodySizeLimit: "5gb" },
  },
  // Холст на 51: WebSocket и HTTP сайдкара Hocuspocus через тот же origin (/canvas-ws → 127.0.0.1:1235).
  // nginx на 51 уже пробрасывает Upgrade/Connection на :3000, а next start проксирует upgrade для внешних rewrites
  // (router-server upgradeHandler → proxyRequest, ws: true). Путь /ws-internal/* сайдкара так недостижим.
  async rewrites() {
    const ws = (process.env.CANVAS_WS_INTERNAL_URL || "http://127.0.0.1:1235").replace(/\/+$/, "");
    return {
      beforeFiles: [
        { source: "/canvas-ws", destination: `${ws}/canvas-ws` },
        { source: "/canvas-ws/:path*", destination: `${ws}/canvas-ws/:path*` },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        // Общие заголовки без CSP — для всех путей, включая /api/chat/blobs/*.
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Strict-Transport-Security", value: "max-age=15552000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), display-capture=(self), geolocation=()" },
        ],
      },
      {
        // P0 XSS hotfix: глобальный CSP из headers() перетирает CSP роута, поэтому
        // /api/chat/blobs/* исключён — CSP (sandbox) ставит сам роут.
        source: "/:path((?!api/chat/blobs/).*)",
        headers: [
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob:",
              "media-src 'self' blob:",
              "font-src 'self'",
              "connect-src 'self' https://*.push.apple.com https://fcm.googleapis.com https://updates.push.services.mozilla.com stun:stun.l.google.com:19302",
              "worker-src 'self' blob:",
              "frame-src 'self'",
              "frame-ancestors 'self'",
              "base-uri 'self'",
              "form-action 'self'",
            ].join("; "),
          },
        ],
      },
      {
        // 2.1b: ассеты холста (в т.ч. санитизированный SVG) — CSP без скриптов. Правило стоит ПОСЛЕ глобального:
        // при совпадении ключа побеждает последнее, иначе глобальный CSP перетёр бы SVG_RESPONSE_HEADERS роута.
        source: "/api/canvas/:id/assets/:key",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; style-src 'unsafe-inline'" }],
      },
      {
        // QA BUG-21-03: вложения комментариев — CSP sandbox (PLAN §10.6). Как и у ассетов, правило ПОСЛЕ глобального,
        // иначе глобальный CSP перетирает заголовок роута. Значение совпадает с роутом comment-files.
        source: "/api/canvas/:id/comment-files/:attachmentId",
        headers: [{ key: "Content-Security-Policy", value: "sandbox; default-src 'none'" }],
      },
    ];
  },
};

export default nextConfig as NextConfig;
