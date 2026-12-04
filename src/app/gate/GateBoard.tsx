"use client";

import { useEffect, useRef, useState } from "react";

type Media = { kind: "video" | "image"; name: string; v: number };
type Duty = {
  show: boolean;
  trash: { id: string; name: string } | null;
  clean: { id: string; name: string }[];
  labels: { trash: string; clean: string };
};

/** 17:40–18:20 Asia/Omsk, checked by the TV clock so the card appears on the minute. */
function inDutyWindow(now = new Date()) {
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Omsk", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  const [h, m] = hm.split(":").map(Number);
  const mins = h * 60 + m;
  return mins >= 17 * 60 + 40 && mins < 18 * 60 + 20;
}

const CSS = `
html, body { margin: 0; background: #16324f; }
.vd-gate {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  overflow: hidden;
  background: #16324f;
  color: #16324f;
  font-family: Arial, Helvetica, sans-serif;
}
.vd-gate-media, .vd-gate-media img, .vd-gate-media video {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  border: 0;
}
.vd-gate-media img, .vd-gate-media video { object-fit: cover; }
.vd-gate-side {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 40%;
  background: #f3eee6;
  text-align: center;
}
.vd-gate-side:before {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  bottom: 0;
  width: 6px;
  background: #a57c3b;
}
.vd-gate-gold {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 8px;
  background: #a57c3b;
}
.vd-gate-mid { display: table; width: 100%; height: 100%; }
.vd-gate-cell { display: table-cell; vertical-align: middle; padding: 36px 28px 28px; }
.vd-gate-stamp {
  margin: 0;
  font-family: Georgia, "Times New Roman", Times, serif;
  font-size: 15px;
  letter-spacing: 0.12em;
  color: #a57c3b;
}
.vd-gate-title {
  margin: 8px 0 0;
  font-family: Georgia, "Times New Roman", Times, serif;
  font-size: 34px;
  line-height: 1.1;
  font-weight: 700;
  color: #16324f;
}
.vd-gate-clock {
  margin: 18px 0 0;
  font-family: Georgia, "Times New Roman", Times, serif;
  font-size: 72px;
  line-height: 1;
  font-weight: 700;
  color: #16324f;
}
.vd-gate-caption { margin: 16px 8px 0; font-size: 20px; line-height: 1.35; color: #6b6258; }
.vd-gate-qrbox {
  width: 78%;
  margin: 20px auto 0;
  background: #fffcf7;
  border: 3px solid #a57c3b;
  padding: 14px;
}
.vd-gate-qrbox img {
  display: block;
  width: 100%;
  height: auto;
  max-width: 100%;
  border: 0;
}
.vd-gate-note { margin: 18px 8px 0; font-size: 16px; line-height: 1.4; color: #6b6258; }
.vd-gate-duty {
  position: absolute;
  top: 6%;
  left: 3%;
  width: 52%;
  background: #fff7e6;
  border: 6px solid #d99a1e;
  border-radius: 18px;
  padding: 28px 34px;
  box-shadow: 0 10px 40px rgba(0,0,0,0.35);
  z-index: 5;
}
.vd-gate-duty-h {
  margin: 0;
  font-family: Georgia, "Times New Roman", Times, serif;
  font-size: 52px;
  line-height: 1.1;
  font-weight: 700;
  color: #8a5a00;
}
.vd-gate-duty-row { margin: 22px 0 0; }
.vd-gate-duty-role { margin: 0; font-size: 30px; font-weight: 700; color: #a57c3b; text-transform: uppercase; letter-spacing: 0.04em; }
.vd-gate-duty-name { margin: 4px 0 0; font-size: 46px; line-height: 1.15; font-weight: 700; color: #16324f; }
.vd-gate-wait { margin: 24px 12px 0; font-size: 22px; line-height: 1.4; color: #6b6258; }
`;

export function GateBoard({ kioskKey = "" }: { kioskKey?: string }) {
  const [qr, setQr] = useState("");
  const [error, setError] = useState("");
  const [clock, setClock] = useState("");
  const [media, setMedia] = useState<Media | null>(null);
  const [duty, setDuty] = useState<Duty | null>(null);
  const [dutyOn, setDutyOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const boardUrl = kioskKey ? `/api/gate/board?k=${encodeURIComponent(kioskKey)}` : "/api/qr/board";
  const src = media
    ? kioskKey
      ? `/api/gate/media?k=${encodeURIComponent(kioskKey)}&v=${media.v}`
      : `/api/qr/media?v=${media.v}`
    : "";

  useEffect(() => {
    let stop = false;
    async function load() {
      const res = await fetch(boardUrl, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (stop) return;
      if (!res.ok || !data.qr) {
        setQr("");
        setMedia(null);
        setError(data.error || "Нет доступа к экрану");
        return;
      }
      setError("");
      setQr(data.qr);
      const next = data.media;
      setMedia(next && (next.kind === "video" || next.kind === "image") ? next : null);
      const d = data.duty;
      setDuty(d && (d.trash || (Array.isArray(d.clean) && d.clean.length)) ? d : null);
    }
    void load();
    const refresh = setInterval(() => void load(), 60_000);
    const tick = setInterval(() => {
      setDutyOn(inDutyWindow());
      setClock(
        new Date().toLocaleTimeString("ru-RU", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Asia/Omsk",
        }),
      );
    }, 1000);
    return () => {
      stop = true;
      clearInterval(refresh);
      clearInterval(tick);
    };
  }, [boardUrl]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = true;
    void el.play().catch(() => null);
  }, [src]);

  return (
    <main className="vd-gate">
      <style>{CSS}</style>
      {src && media?.kind === "video" ? (
        <div className="vd-gate-media">
          <video ref={videoRef} key={src} src={src} autoPlay muted loop playsInline preload="auto" />
        </div>
      ) : null}
      {src && media?.kind === "image" ? (
        <div className="vd-gate-media">
          <img key={src} src={src} alt="" />
        </div>
      ) : null}
      {duty && dutyOn ? (
        <section className="vd-gate-duty" aria-live="polite">
          <p className="vd-gate-duty-h">Сегодня дежурят</p>
          {duty.trash ? (
            <div className="vd-gate-duty-row">
              <p className="vd-gate-duty-role">{duty.labels.trash}</p>
              <p className="vd-gate-duty-name">{duty.trash.name}</p>
            </div>
          ) : null}
          {duty.clean.length ? (
            <div className="vd-gate-duty-row">
              <p className="vd-gate-duty-role">{duty.labels.clean}</p>
              {duty.clean.map((p) => (
                <p key={p.id} className="vd-gate-duty-name">{p.name}</p>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
      <section className="vd-gate-side">
        <div className="vd-gate-gold" />
        <div className="vd-gate-mid">
          <div className="vd-gate-cell">
            <p className="vd-gate-stamp">ООО «Видеаль Медиа»</p>
            <p className="vd-gate-title">Видеал.Док</p>
            <p className="vd-gate-clock">{clock || "—"}</p>
            <p className="vd-gate-caption">Отсканируйте, чтобы отметить приход или уход</p>
            {qr ? (
              <div className="vd-gate-qrbox">
                <img src={qr} width={640} height={640} alt="QR для отметки прихода и ухода" />
              </div>
            ) : (
              <p className="vd-gate-wait">{error || "Готовим код…"}</p>
            )}
            <p className="vd-gate-note">Код меняется каждые два часа. Время — Омск.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
