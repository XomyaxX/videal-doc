"use client";

import { useEffect, useState } from "react";
import { Button, Card, ErrorText, Input } from "@/components/ui";
import { decryptBackup, encryptBackup } from "@/lib/chat-crypto";
import { createAndPublishIdentity, getStoredIdentity, replaceIdentity, restoreIdentity } from "@/lib/chat-client";
import { idbSetIdentity } from "@/lib/chat-store";

export function ChatKeysCard({ userId }: { userId: string }) {
  const [hasLocal, setHasLocal] = useState(false);
  const [hasServer, setHasServer] = useState(false);
  const [phrase, setPhrase] = useState("");
  const [restore, setRestore] = useState("");
  const [code, setCode] = useState("");
  const [offerId, setOfferId] = useState("");
  const [shownOffer, setShownOffer] = useState<{ id: string; code: string } | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const row = await fetch("/api/chat/identity").then((r) => r.json()).catch(() => ({}));
    setHasServer(Boolean(row.identity));
    setHasLocal(Boolean(await getStoredIdentity(userId)));
  }

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  async function gen() {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const out = await createAndPublishIdentity(userId);
      setPhrase(out.phrase);
      setHasLocal(true);
      setHasServer(true);
      setMsg("Запишите 12 слов. Их больше не покажем.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Ошибка");
    }
    setBusy(false);
  }

  async function doRestore() {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      await restoreIdentity(userId, restore);
      setHasLocal(true);
      setMsg("Ключ восстановлен на этом устройстве");
      setRestore("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Ошибка");
    }
    setBusy(false);
  }

  async function makeLink() {
    const ident = await getStoredIdentity(userId);
    if (!ident) {
      setErr("Сначала восстановите ключ на этом устройстве");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const codeStr = String(Math.floor(100000 + Math.random() * 900000));
      const backup = await encryptBackup(ident.privatePkcs8, codeStr);
      const res = await fetch("/api/chat/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ciphertext: backup.encryptedBackup, iv: backup.backupIv, salt: backup.backupSalt }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Не вышло");
      setShownOffer({ id: data.id, code: codeStr });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Ошибка");
    }
    setBusy(false);
  }

  async function acceptLink() {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const res = await fetch(`/api/chat/link/${offerId.trim()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Код истёк");
      const pkcs8 = await decryptBackup(
        { encryptedBackup: data.ciphertext, backupIv: data.iv, backupSalt: data.salt },
        code.trim(),
      );
      const idn = await fetch("/api/chat/identity").then((r) => r.json());
      if (!idn.identity?.publicKey) throw new Error("Нет открытого ключа");
      await idbSetIdentity({ userId, publicKey: idn.identity.publicKey, privatePkcs8: pkcs8 });
      setHasLocal(true);
      setMsg("Устройство привязано");
      setCode("");
      setOfferId("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Ошибка");
    }
    setBusy(false);
  }

  async function reset() {
    if (busy) return;
    if (!confirm("Старые чаты на этом устройстве не откроются, пока не введёте 12 слов. Сменить ключ?")) return;
    setBusy(true);
    try {
      const out = await replaceIdentity(userId);
      setPhrase(out.phrase);
      setHasLocal(true);
      setMsg("Новый ключ. Запишите слова. Собеседникам нужно написать вам снова.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Ошибка");
    }
    setBusy(false);
  }

  return (
    <Card className="max-w-lg space-y-3">
      <h2 className="font-serif text-xl text-navy">Ключ чата</h2>
      <p className="text-sm text-muted">
        Переписка шифруется на устройстве. Сервер и админ видят только набор символов. Ключ живёт в этом браузере на
        сайте www.videal-doc.ru. Сброс сайта без 12 слов — история на этом устройстве не откроется.
      </p>
      <p className="text-sm">
        На этом устройстве: {hasLocal ? "ключ есть" : "ключа нет"}
        {hasServer ? " · запас на сервере (закрытый, под словами)" : " · запаса ещё нет"}
      </p>
      {phrase ? (
        <div className="rounded-xl bg-paper p-3">
          <p className="text-xs font-semibold uppercase text-muted">Запишите и спрячьте</p>
          <p className="mt-1 font-mono text-sm leading-relaxed text-navy">{phrase}</p>
        </div>
      ) : null}
      {!hasLocal && !hasServer ? (
        <Button type="button" disabled={busy} onClick={() => void gen()}>
          Создать ключ
        </Button>
      ) : null}
      {!hasLocal && hasServer ? (
        <div className="space-y-2">
          <Input value={restore} onChange={(e) => setRestore(e.target.value)} placeholder="12 слов через пробел" />
          <Button type="button" disabled={busy} onClick={() => void doRestore()}>
            Восстановить
          </Button>
        </div>
      ) : null}
      {hasLocal ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void makeLink()}>
            Привязать другое устройство
          </Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void reset()}>
            Сменить ключ
          </Button>
        </div>
      ) : null}
      {shownOffer ? (
        <p className="rounded-xl bg-paper p-3 text-sm">
          На другом устройстве (уже под этой учёткой) введите номер{" "}
          <span className="font-mono font-semibold">{shownOffer.id}</span> и код{" "}
          <span className="font-mono font-semibold">{shownOffer.code}</span>. Живёт 2 минуты.
        </p>
      ) : null}
      <div className="space-y-2">
        <p className="text-sm font-semibold text-navy">Это новое устройство</p>
        <Input value={offerId} onChange={(e) => setOfferId(e.target.value)} placeholder="Номер с того экрана" />
        <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Код из 6 цифр" />
        <Button type="button" variant="secondary" disabled={busy || !offerId || !code} onClick={() => void acceptLink()}>
          Привязать сюда
        </Button>
      </div>
      <ErrorText>{err}</ErrorText>
      {msg ? <p className="text-sm text-ok">{msg}</p> : null}
    </Card>
  );
}
