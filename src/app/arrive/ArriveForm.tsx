"use client";

import { useState } from "react";
import { Button, Card } from "@/components/ui";

function clock(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Omsk" });
}

export function ArriveForm({
  token,
  valid,
  name,
  inAt,
  outAt,
  forgot,
  closed,
  dutyToday = null,
}: {
  dutyToday?: { trash: boolean; clean: boolean; label: string } | null;
  token: string;
  valid: boolean;
  name: string;
  inAt: string | null;
  outAt: string | null;
  forgot: boolean;
  closed: string;
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [came, setCame] = useState(inAt);
  const [left, setLeft] = useState(outAt);
  const [leftForgot, setLeftForgot] = useState(forgot);
  const [note, setNote] = useState("");
  const [joke, setJoke] = useState(false);
  const [dutyOk, setDutyOk] = useState(false);

  async function act(kind: "in" | "out") {
    if (kind === "out" && dutyToday && !dutyOk) {
      const ok = window.confirm(`Сегодня ваше дежурство: ${dutyToday.label}. Вы уже сделали? Отметить уход?`);
      if (!ok) return;
      setDutyOk(true);
    }
    setBusy(kind);
    setError("");
    setNote("");
    const res = await fetch("/api/gate/mark", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ t: token, kind }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) {
      setError(data.error || "Не удалось отметить");
      return;
    }
    setCame(data.inAt || null);
    setLeft(data.outAt || null);
    setLeftForgot(data.outSource === "forgot");
    setNote(data.already ? "Эта отметка уже стоит." : kind === "in" ? "Приход отмечен." : "Уход отмечен.");
    if (kind === "in" && data.joke) setJoke(true);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      {joke ? (
        <button
          type="button"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black p-3"
          onClick={() => setJoke(false)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/api/gate/joke" alt="" className="max-h-full max-w-full rounded-2xl object-contain" />
        </button>
      ) : null}
      <Card>
        <p className="text-sm text-muted">Отметка у входа</p>
        <h1 className="mt-1 font-serif text-3xl text-navy">{name}</h1>
        {closed ? (
          <p className="mt-4 text-[15px]">{closed}</p>
        ) : valid ? (
          <>
            <p className="mt-4 text-sm text-muted">
              {came ? `Приход ${clock(came)}` : "Приход ещё не отмечен"}
              {left ? `. Уход ${clock(left)}${leftForgot ? ", забыл отметиться" : ""}` : ""}
            </p>
            {dutyToday ? (
              <div className="mt-4 rounded-xl border-4 border-amber-500 bg-amber-100 p-4 text-amber-950 dark:bg-amber-900/40 dark:text-amber-100">
                <p className="text-lg font-bold">Сегодня ваше дежурство: {dutyToday.label}.</p>
                <p className="mt-1 text-base font-semibold">Не уходите, пока не сделали.</p>
              </div>
            ) : null}
            <div className="mt-5 grid gap-3">
              <Button type="button" disabled={Boolean(busy)} onClick={() => void act("in")}>
                {busy === "in" ? "Отмечаем…" : "Отметить приход"}
              </Button>
              <Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => void act("out")}>
                {busy === "out" ? "Отмечаем…" : "Отметить уход"}
              </Button>
            </div>
          </>
        ) : (
          <p className="mt-4 text-[15px]">Код на телевизоре уже сменился. Отсканируйте QR ещё раз.</p>
        )}
        {note ? <p className="mt-4 text-sm text-muted">{note}</p> : null}
        {note && left && dutyToday ? (
          <p className="mt-2 text-sm font-semibold text-amber-700">Не забудьте: {dutyToday.label}.</p>
        ) : null}
        {error ? <p className="mt-4 text-sm text-bad">{error}</p> : null}
        {error.includes("Нужно войти") ? (
          <a href="/login/2fa" className="mt-4 block text-sm font-semibold text-navy underline">
            Завершить вход
          </a>
        ) : null}
        <a href="/" className="mt-4 block text-sm text-muted underline">
          На главную
        </a>
      </Card>
    </main>
  );
}
