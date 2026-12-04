export const RESET_PASSWORD_REFERRER_POLICY = "no-referrer" as const;

/** Снимает token из query, оставляя путь, прочие параметры и hash. */
export function captureAndStripResetToken(href: string): { token: string; displayUrl: string } {
  const url = new URL(href, "http://127.0.0.1");
  const token = url.searchParams.get("token") || "";
  url.searchParams.delete("token");
  const qs = url.searchParams.toString();
  const displayUrl = `${url.pathname}${qs ? `?${qs}` : ""}${url.hash}`;
  return { token, displayUrl };
}

export function applyResetPasswordHeaders(
  pathname: string,
  headers: { set: (name: string, value: string) => void },
) {
  if (pathname === "/reset-password") {
    headers.set("Referrer-Policy", RESET_PASSWORD_REFERRER_POLICY);
  }
}
