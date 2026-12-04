import { readFile, stat, statfs } from "fs/promises";
import { execFile } from "child_process";

/** Порог для /api/health (не менять без нужды). */
export const STALE_HEALTH_HOURS = 36;
/** Порог «просрочено» для плитки UI на /admin/backup. */
export const STALE_UI_HOURS = 26;

const STATUS_FILE = "/var/lib/nas-backup/status.json";
const MARKERS = [
  "/mnt/nas-backup/.last-backup-ok",
  "/mnt/nas-backup/Videal-Ubuntu/.last-backup-ok",
];

export type NasBackupFreshness = {
  found: boolean;
  backupOk: boolean;
  ageHours: number | null;
};

async function lastOkMs() {
  let newest = 0;
  try {
    const raw = await readFile(/* turbopackIgnore: true */ STATUS_FILE, "utf8");
    const data = JSON.parse(raw) as { last_ok?: string; finished?: string };
    const t = Date.parse(String(data.last_ok || data.finished || ""));
    if (Number.isFinite(t) && t > newest) newest = t;
  } catch {
    /* missing or unreadable */
  }
  for (const p of MARKERS) {
    try {
      const st = await stat(/* turbopackIgnore: true */ p);
      if (st.mtimeMs > newest) newest = st.mtimeMs;
    } catch {
      /* unmounted or old dest */
    }
  }
  return newest;
}

export async function nasBackupFreshness(now = Date.now()): Promise<NasBackupFreshness> {
  const newest = await lastOkMs();
  if (!newest) return { found: false, backupOk: false, ageHours: null };
  const ageHours = (now - newest) / 36e5;
  return { found: true, backupOk: ageHours < STALE_HEALTH_HOURS, ageHours };
}

export type NasUiState = "success" | "failed" | "running" | "stale" | "nodata";

export type NasBackupView = {
  state: NasUiState;
  rawState: string | null;
  message: string | null;
  lastOk: string | null; // ISO
  finished: string | null; // ISO
  ageHours: number | null;
  nextRun: string | null; // текст из systemd, как есть
  freeRoot: number | null; // байт
  freeSrv: number | null;
};

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function timerNext(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      "systemctl",
      ["show", "nas-backup.timer", "-p", "NextElapseUSecRealtime", "--value"],
      { timeout: 2000 },
      (err, out) => {
        const v = String(out || "").trim();
        resolve(err || !v || v === "n/a" ? null : v);
      },
    );
  });
}

async function freeBytes(p: string): Promise<number | null> {
  try {
    const s = await statfs(/* turbopackIgnore: true */ p);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

/** Только чтение status.json; lock-файл намеренно игнорируется (после успеха он 0 байт). */
export async function nasBackupView(now = Date.now()): Promise<NasBackupView> {
  const [nextRun, freeRoot, freeSrv] = await Promise.all([timerNext(), freeBytes("/"), freeBytes("/srv")]);
  const base: NasBackupView = {
    state: "nodata", rawState: null, message: null, lastOk: null, finished: null,
    ageHours: null, nextRun, freeRoot, freeSrv,
  };
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(await readFile(/* turbopackIgnore: true */ STATUS_FILE, "utf8"));
    if (!data || typeof data !== "object") return base;
  } catch {
    return base;
  }
  const rawState = str(data.state);
  const lastOk = str(data.last_ok);
  const finished = str(data.finished);
  const okMs = Date.parse(lastOk || "");
  const ageHours = Number.isFinite(okMs) ? (now - okMs) / 36e5 : null;
  let state: NasUiState;
  const rs = (rawState || "").toLowerCase();
  if (rs === "running" || rs === "started") state = "running";
  else if (rs === "failed" || rs === "error" || rs === "partial") state = "failed";
  else if (rs === "success" || rs === "ok") state = "success";
  else state = ageHours == null ? "nodata" : "success";
  if (state === "success" && (ageHours == null || ageHours > STALE_UI_HOURS)) state = ageHours == null ? "nodata" : "stale";
  return { ...base, state, rawState, message: str(data.message), lastOk, finished, ageHours };
}
