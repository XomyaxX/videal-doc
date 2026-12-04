"use client";

import { useState } from "react";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";

export default function ForgotPasswordPage() {
  const [ident, setIdent] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    const res = await fetch("/api/auth/password/forgot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login: ident }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error || "Не удалось отправить запрос");
      return;
    }
    setMessage(data.message || "Если такой аккаунт есть, мы отправили ссылку на почту.");
  }

  return (
    <div className="flex min-h-full items-center justify-center px-4">
      <Card className="w-full max-w-md">
        <h1 className="font-serif text-2xl text-navy">Восстановление пароля</h1>
        <p className="mt-1 text-muted">Укажите логин или email — если аккаунт есть, отправим ссылку на почту из профиля.</p>
        <form onSubmit={submit} className="mt-5 space-y-3">
          <ErrorText>{error}</ErrorText>
          {message ? <p className="text-sm text-ok">{message}</p> : null}
          <Field label="Логин или email">
            <Input
              value={ident}
              onChange={(e) => setIdent(e.target.value)}
              autoComplete="username"
              required
            />
          </Field>
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "Отправляем…" : "Отправить ссылку"}
          </Button>
          <p className="text-center text-sm">
            <a href="/login" className="text-navy underline decoration-gold/60 underline-offset-2 hover:text-gold">
              Вернуться ко входу
            </a>
          </p>
        </form>
      </Card>
    </div>
  );
}
