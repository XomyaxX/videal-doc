import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { dayplanOnlyDecision, dayplanOnlyRelevant } from "@/lib/dayplan-only";
import { applyResetPasswordHeaders } from "@/lib/reset-password-url";

const PUBLIC = [
  "/login",
  "/pc",
  "/api/pc",
  "/api/auth/login",
  "/api/auth/switch",
  "/api/auth/accounts",
  "/api/auth/2fa",
  "/forgot-password",
  "/reset-password",
  "/api/auth/password/forgot",
  "/api/auth/password/reset",
  "/api/push/vapid",
  "/meet/join",
  "/api/meet/guest",
  "/l",
  "/api/l",
  "/gate",
  "/qr",
  "/api/gate/board",
  "/api/gate/media",
  "/api/qr/board",
  "/api/qr/image",
  "/api/qr/media",
  "/api/qr/poster",
  "/api/qr/screen",
  // Сайдкар → CRM (CONTRACT-realtime): без сессии; маршрут сам пускает только loopback без прокси-заголовков + X-Canvas-Internal, иначе 404.
  "/api/canvas/ws-internal",
];

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
// Mark endpoints answer with their own «отстранены» text; ping is harmless.
const SUSPEND_GUARD_SKIP = ["/api/auth/", "/api/gate/mark", "/api/presence/in", "/api/presence/out", "/api/presence/ping"];
const roCache = new Map<string, { ro: boolean; at: number }>();

async function readOnlySuspended(req: NextRequest, token: string): Promise<boolean> {
  const hit = roCache.get(token);
  if (hit && Date.now() - hit.at < 30_000) return hit.ro;
  let ro = false;
  try {
    const port = process.env.PORT || "3000";
    const r = await fetch(`http://127.0.0.1:${port}/api/auth/suspension`, {
      headers: { cookie: req.headers.get("cookie") || "" },
      cache: "no-store",
    });
    if (r.ok) ro = Boolean(((await r.json()) as { readOnly?: boolean }).readOnly);
  } catch {
    ro = false;
  }
  if (roCache.size > 2000) roCache.clear();
  roCache.set(token, { ro, at: Date.now() });
  return ro;
}

// Флаг prod.dayplan_only: кэш на 15 с по токену (после включения/выключения флага действует не позже чем через 15 с).
const dpCache = new Map<string, { dept: string | null; at: number }>();

async function dayplanOnlyDept(token: string): Promise<string | null> {
  const hit = dpCache.get(token);
  if (hit && Date.now() - hit.at < 15_000) return hit.dept;
  let dept: string | null = null;
  try {
    const port = process.env.PORT || "3000";
    const r = await fetch(`http://127.0.0.1:${port}/api/auth/dayplan-only`, {
      headers: { cookie: `vd_session=${token}` },
      cache: "no-store",
    });
    if (r.ok) dept = ((await r.json()) as { dept?: string | null }).dept || null;
  } catch {
    dept = null;
  }
  if (dpCache.size > 2000) dpCache.clear();
  dpCache.set(token, { dept, at: Date.now() });
  return dept;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-vd-path", pathname);
  const pass = () => {
    const res = NextResponse.next({ request: { headers: requestHeaders } });
    // TechSEO: служебные/закрытые страницы не индексируются.
    if (pathname === "/login" || pathname.startsWith("/login/") || pathname === "/forgot-password" || pathname === "/reset-password" || pathname.startsWith("/api/health")) {
      res.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    if (pathname.startsWith("/api/health")) res.headers.set("Cache-Control", "no-store");
    applyResetPasswordHeaders(pathname, res.headers);
    return res;
  };
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/fonts") ||
    pathname.startsWith("/icons") ||
    pathname.startsWith("/excalidraw-assets/") ||
    pathname === "/favicon.ico" ||
    pathname === "/sw.js" ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/apple-touch-icon.png" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    pathname === "/sitemap_index.xml" ||
    pathname.startsWith("/api/health") ||
    pathname === "/api/office-beacon"
  ) {
    return pass();
  }
  const token = req.cookies.get("vd_session")?.value;
  const guest = req.cookies.get("vd_meet_guest")?.value;
  const isPublic = PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"));
  if (isPublic) return pass();
  if (!token && guest && (pathname.startsWith("/api/meet/") || pathname === "/api/meet/ice")) return pass();
  if (!token) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", pathname + req.nextUrl.search);
    return NextResponse.redirect(url);
  }
  if (
    pathname.startsWith("/api/") &&
    MUTATING.has(req.method) &&
    !SUSPEND_GUARD_SKIP.some((p) => pathname.startsWith(p)) &&
    (await readOnlySuspended(req, token))
  ) {
    return NextResponse.json({ error: "Вы отстранены, доступен только просмотр" }, { status: 403 });
  }
  if (dayplanOnlyRelevant(pathname)) {
    const d = dayplanOnlyDecision(pathname, req.nextUrl.searchParams, await dayplanOnlyDept(token));
    if (d.kind === "deny") {
      return NextResponse.json({ error: "В «Производстве» вам доступен только «План дня»" }, { status: 403 });
    }
    if (d.kind === "redirect") {
      const url = req.nextUrl.clone();
      const [p, q] = d.to.split("?");
      url.pathname = p;
      url.search = q ? `?${q}` : "";
      return NextResponse.redirect(url);
    }
  }
  return pass();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw.js|api/library|api/data|api/upload|api/files|api/chat/.+/blobs|api/meet/.+/files|api/meet/.+/recording|api/admin/gate-bg).*)",
  ],
};
