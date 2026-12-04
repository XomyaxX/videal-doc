import { Card } from "@/components/ui";
import { STALE_UI_HOURS, type NasBackupView } from "@/lib/nas-backup-status";

const LABEL: Record<NasBackupView["state"], { text: string; cls: string }> = {
  success: { text: "Успех", cls: "text-ok" },
  failed: { text: "Ошибка", cls: "text-bad" },
  running: { text: "Идёт копирование", cls: "text-navy" },
  stale: { text: "Просрочено", cls: "text-bad" },
  nodata: { text: "Нет данных", cls: "text-muted" },
};

function fmt(iso: string | null) {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Asia/Omsk", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(t) + " (Омск, UTC+6)";
}

function gb(n: number | null) {
  return n == null ? "—" : `${(n / 1024 ** 3).toFixed(1)} ГБ`;
}

export function NasBackupTile({ v }: { v: NasBackupView }) {
  const l = LABEL[v.state];
  const red = v.state === "stale" || v.state === "failed" ||
    (v.ageHours != null && v.ageHours > STALE_UI_HOURS);
  return (
    <Card className={`mb-6 max-w-lg space-y-2 ${red ? "border-bad" : ""}`}>
      <h2 className="font-serif text-xl text-navy">Копия на NAS</h2>
      <p className="text-sm">
        Статус: <b className={l.cls}>{l.text}</b>
        {v.state === "failed" && v.message ? <span className="text-muted"> — {v.message}</span> : null}
      </p>
      <p className={`text-sm ${red ? "font-semibold text-bad" : ""}`}>
        Последний успех: {fmt(v.lastOk || (v.rawState === "success" ? v.finished : null))}
        {v.ageHours != null ? ` · ${Math.round(v.ageHours)} ч назад` : ""}
      </p>
      {v.nextRun ? <p className="text-sm text-muted">Следующий запуск: {v.nextRun}</p> : null}
      <p className="text-sm">Куда: <span className="font-mono">{"//192.168.1.36/Ubuntu"}</span></p>
      <ul className="text-sm">
        <li>✔ share (/srv/samba/share)</li>
        <li>✔ videal-edo (/srv/videal-edo, без node_modules/.next) — код, data/files, снимки базы</li>
      </ul>
      <p className="text-sm text-muted">
        Снимки базы из списка ниже хранятся на сервере и попадают на NAS в составе videal-edo. Уведомления о копии приходят на почту.
      </p>
      {v.freeRoot != null || v.freeSrv != null ? (
        <p className="text-xs text-muted">Свободно: / {gb(v.freeRoot)} · /srv {gb(v.freeSrv)}</p>
      ) : null}
    </Card>
  );
}
