"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { RESET_PASSWORD_REFERRER_POLICY, captureAndStripResetToken } from "@/lib/reset-password-url";

function ResetPasswordForm() {
  const params = useSearchParams();
  const captured = useRef(false);
  const [token, setToken] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (captured.current) return;
    captured.current = true;
    const href = window.location.href;
    const result = captureAndStripResetToken(href);
    setToken(result.token);
    if (!result.token) setError("В ссылке нет токена. Запросите сброс ещё раз.");
    window.history.replaceState(window.history.state, "", result.displayUrl);
  }, [params]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError("");
    const res = await fetch("/api/auth/password/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, next, confirm }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error || "Не удалось сохранить пароль");
      return;
    }
    window.location.href = "/login";
  }

  return (
    <div className="flex min-h-full items-center justify-center px-4">
      <meta name="referrer" content={RESET_PASSWORD_REFERRER_POLICY} />
      <Card className="w-full max-w-md">
        <h1 className="font-serif text-2xl text-navy">Новый пароль</h1>
        <p className="mt-1 text-muted">Придумайте пароль не короче 10 символов. Ссылка из письма одноразовая.</p>
        <form onSubmit={submit} className="mt-5 space-y-3">
          <ErrorText>{error}</ErrorText>
          <Field label="Новый пароль">
            <Input
              type="password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              minLength={10}
              autoComplete="new-password"
              required
            />
          </Field>
          <Field label="Повторите пароль">
            <Input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              minLength={10}
              autoComplete="new-password"
              required
            />
          </Field>
          <Button type="submit" className="w-full" disabled={busy || !token}>
            {busy ? "Сохраняем…" : "Сохранить и перейти ко входу"}
          </Button>
        </form>
      </Card>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="flex min-h-full items-center justify-center px-4">Загрузка…</div>}>
      <ResetPasswordForm />
    </Suspense>
  );
}
