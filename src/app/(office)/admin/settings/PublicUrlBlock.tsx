"use client";

import { useEffect, useState } from "react";
import { Card, Button } from "@/components/ui";

const MASK = "https://••••••••.trycloudflare.com";

export function PublicUrlBlock({ initialReady, canReveal }: { initialReady: boolean; canReveal: boolean }) {
  const [ready, setReady] = useState(initialReady);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const res = await fetch("/api/admin/public-url", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (!stop) setReady(Boolean(data.ready));
      } catch {
        /* keep last */
      }
    }
    const t = setInterval(load, 15000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);

  async function toggle() {
    if (url) {
      setUrl(null);
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/admin/settings/tunnel-url", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setErr(data.error || "Не удалось");
      else if (typeof data.url === "string") setUrl(data.url);
      else setErr("Туннель ещё не выдал адрес");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mb-6 max-w-lg">
      <h2 className="font-serif text-xl text-navy">Ссылка из интернета</h2>
      {!canReveal ? (
        <p className="mt-3 text-[15px] text-muted">Адрес туннеля скрыт (доступен суперадмину).</p>
      ) : !ready ? (
        <p className="mt-3 text-[15px] text-muted">Туннель ещё не выдал адрес, подождите минуту.</p>
      ) : (
        <div className="mt-3 space-y-2">
          {url ? (
            <a href={url} target="_blank" rel="noreferrer"
              className="block break-all font-serif text-2xl text-gold underline decoration-gold/40 underline-offset-4 hover:decoration-gold">
              {url}
            </a>
          ) : (
            <p className="break-all font-serif text-2xl text-muted">{MASK}</p>
          )}
          <Button type="button" disabled={busy} onClick={toggle}>
            {url ? "Скрыть" : busy ? "…" : "Показать"}
          </Button>
          {err ? <p className="text-sm text-bad">{err}</p> : null}
          <p className="text-xs text-muted">Показ адреса записывается в журнал.</p>
        </div>
      )}
      <p className="mt-3 text-[15px] text-muted">
        С телефона и из дома открывать это. После перезагрузки сервера ссылка может смениться — зайдите сюда с офисного ПК.
      </p>
    </Card>
  );
}
