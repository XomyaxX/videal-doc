export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  installFastStop();
  const { tuneSqlite } = await import("./lib/prisma");
  const { tickReminders } = await import("./lib/reminders");
  const { tickPresence } = await import("./lib/presence");
  tuneSqlite().catch((e) => console.error("sqlite", e));
  // временные zip «Скачать всё связанное»: чистка при старте и раз в 10 мин (TTL)
  import("./lib/related-zip-job")
    .then((m) => m.startRelatedSweeper())
    .catch((e) => console.error("related-zip sweep", e));
  const hour = 60 * 60 * 1000;
  const { tickMeetJobs } = await import("./lib/meet-summary");
  tickReminders().catch((e) => console.error("reminders", e));
  tickPresence().catch((e) => console.error("presence", e));
  tickMeetJobs().catch((e) => console.error("meet-jobs", e));
  setInterval(() => {
    tickReminders().catch((e) => console.error("reminders", e));
  }, hour);
  setInterval(() => {
    tickPresence().catch((e) => console.error("presence", e));
  }, 5 * 60 * 1000);
  const { tickAttendanceMail } = await import("./lib/attendance-mail");
  setInterval(() => {
    tickAttendanceMail().catch((e) => console.error("attendance-mail", e));
  }, 5 * 60 * 1000);
  setInterval(() => {
    tickMeetJobs().catch((e) => console.error("meet-jobs", e));
  }, 20 * 1000);
}

/**
 * Быстрая остановка CRM (12.11, простой выката 92 с): на SIGTERM `next start` делает server.close() и ждёт, пока закроются ВСЕ
 * соединения — открытые WebSocket Холста (/canvas-ws через rewrite) и долгие запросы держат его до TimeoutStopSec=90 с, потом SIGKILL.
 * Здесь — срок: текущим запросам даём CRM_STOP_GRACE_MS (5 с), затем выходим сами (код 143, как Next). Клиенты WS переподключаются.
 * Юнит в /etc не меняется.
 */
function installFastStop() {
  const g = globalThis as unknown as { __vdFastStop?: boolean };
  if (g.__vdFastStop) return;
  g.__vdFastStop = true;
  const grace = Math.max(500, Number(process.env.CRM_STOP_GRACE_MS || 5000) || 5000);
  const onStop = (sig: string) => {
    console.log(`[stop] ${sig}: выход не позже чем через ${grace} мс`);
    setTimeout(() => {
      console.log(`[stop] ${grace} мс прошло — выходим, не дожидаясь открытых соединений`);
      process.exit(143);
    }, grace).unref();
  };
  process.once("SIGTERM", () => onStop("SIGTERM"));
  process.once("SIGINT", () => onStop("SIGINT"));
}
