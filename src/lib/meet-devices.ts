/** Логика устройств и ошибок getUserMedia для экрана входа в созвон. Без побочных эффектов — удобно тестировать. */

export type MediaErrorKind = "not-allowed" | "not-found" | "not-readable" | "insecure" | "unknown";

export type MediaErrorInfo = {
  kind: MediaErrorKind;
  title: string;
  body: string;
  retry: boolean;
  httpsHint: boolean;
};

export const DEVICE_PREF_KEY = "vd-meet-devices";

export type DevicePrefs = {
  audioInputId?: string;
  videoInputId?: string;
  audioOutputId?: string;
};

export type DeviceLists = {
  audioInputs: { deviceId: string; label: string }[];
  videoInputs: { deviceId: string; label: string }[];
  audioOutputs: { deviceId: string; label: string }[];
};

export function classifyMediaError(
  err: unknown,
  ctx: { hasMediaDevices?: boolean; isSecureContext?: boolean } = {},
): MediaErrorKind {
  if (ctx.hasMediaDevices === false || ctx.isSecureContext === false) return "insecure";
  const name = err && typeof err === "object" && "name" in err ? String((err as { name: unknown }).name) : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") return "not-allowed";
  if (name === "NotFoundError" || name === "DevicesNotFoundError") return "not-found";
  if (name === "OverconstrainedError") return "not-found";
  if (name === "NotReadableError" || name === "TrackStartError") return "not-readable";
  if (name === "SecurityError") return "insecure";
  return "unknown";
}

export function mediaErrorInfo(kind: MediaErrorKind): MediaErrorInfo {
  switch (kind) {
    case "not-allowed":
      return {
        kind,
        title: "Нет разрешения на микрофон или камеру",
        body:
          "Браузер не показал доступ или вы отклонили запрос. Нажмите на значок замка в адресной строке и разрешите микрофон и камеру, затем попробуйте снова. Так в Chrome, Яндекс.Браузере, Edge и Safari.",
        retry: true,
        httpsHint: false,
      };
    case "not-found":
      return {
        kind,
        title: "Микрофон не найден",
        body: "Браузер не видит микрофон. Подключите устройство и нажмите «Попробовать снова», либо войдите в режиме «Только слушать и смотреть».",
        retry: true,
        httpsHint: false,
      };
    case "not-readable":
      return {
        kind,
        title: "Устройство занято",
        body: "Микрофон или камера заняты другой программой (Zoom, Teams). Закройте её и нажмите «Попробовать снова».",
        retry: true,
        httpsHint: false,
      };
    case "insecure":
      return {
        kind,
        title: "Нужен безопасный адрес",
        body: "На http без HTTPS браузер не даёт доступ к микрофону и камере. Откройте созвон по https://.",
        retry: false,
        httpsHint: true,
      };
    default:
      return {
        kind: "unknown",
        title: "Не удалось включить устройства",
        body: "Проверьте микрофон и камеру и попробуйте снова, либо войдите в режиме «Только слушать и смотреть».",
        retry: true,
        httpsHint: false,
      };
  }
}

/** Меняет только схему http→https у текущего адреса. Хост не выдумываем. */
export function httpsUpgradeUrl(href: string): string | null {
  try {
    const u = new URL(href);
    if (u.protocol !== "http:") return null;
    u.protocol = "https:";
    return u.toString();
  } catch {
    return null;
  }
}

export function loadDevicePrefs(storage: { getItem(key: string): string | null } | null | undefined): DevicePrefs {
  if (!storage) return {};
  try {
    const raw = storage.getItem(DEVICE_PREF_KEY);
    if (!raw) return {};
    const p = JSON.parse(raw) as DevicePrefs;
    return {
      audioInputId: typeof p.audioInputId === "string" ? p.audioInputId : undefined,
      videoInputId: typeof p.videoInputId === "string" ? p.videoInputId : undefined,
      audioOutputId: typeof p.audioOutputId === "string" ? p.audioOutputId : undefined,
    };
  } catch {
    return {};
  }
}

export function saveDevicePrefs(
  storage: { setItem(key: string, value: string): void } | null | undefined,
  prefs: DevicePrefs,
): void {
  if (!storage) return;
  try {
    storage.setItem(DEVICE_PREF_KEY, JSON.stringify(prefs));
  } catch {
    /* quota / private mode */
  }
}

export function buildGumConstraints(
  prefs: DevicePrefs,
  want: { audio: boolean; video: boolean },
): MediaStreamConstraints | null {
  if (!want.audio && !want.video) return null;
  const audio = want.audio
    ? prefs.audioInputId
      ? { deviceId: { ideal: prefs.audioInputId } }
      : true
    : false;
  const video = want.video
    ? prefs.videoInputId
      ? { deviceId: { ideal: prefs.videoInputId }, width: { ideal: 1280 }, height: { ideal: 720 } }
      : { width: { ideal: 1280 }, height: { ideal: 720 } }
    : false;
  return { audio, video };
}

export function groupDevices(
  devices: { kind: string; deviceId: string; label: string }[],
): DeviceLists {
  const labelOf = (d: { deviceId: string; label: string }, i: number, fallback: string) =>
    d.label || `${fallback} ${i + 1}`;
  const audioInputs = devices
    .filter((d) => d.kind === "audioinput" && d.deviceId)
    .map((d, i) => ({ deviceId: d.deviceId, label: labelOf(d, i, "Микрофон") }));
  const videoInputs = devices
    .filter((d) => d.kind === "videoinput" && d.deviceId)
    .map((d, i) => ({ deviceId: d.deviceId, label: labelOf(d, i, "Камера") }));
  const audioOutputs = devices
    .filter((d) => d.kind === "audiooutput" && d.deviceId)
    .map((d, i) => ({ deviceId: d.deviceId, label: labelOf(d, i, "Динамик") }));
  return { audioInputs, videoInputs, audioOutputs };
}

/** RMS уровня по временной области анализатора (0…100). */
export function levelFromTimeDomain(data: ArrayLike<number>): number {
  if (!data.length) return 0;
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    const n = (Number(data[i]) - 128) / 128;
    sum += n * n;
  }
  return Math.min(100, Math.round(Math.sqrt(sum / data.length) * 100));
}

export type PermissionFlag = "granted" | "denied" | "prompt" | "unknown";

export function mapPermissionState(state: string | undefined): PermissionFlag {
  if (state === "granted" || state === "denied" || state === "prompt") return state;
  return "unknown";
}
