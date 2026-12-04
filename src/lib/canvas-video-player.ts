/**
 * Состояние плеера Холста в одном месте — и дизайн, и мудборд.
 * Сейчас только «играет у себя». Поля shared/hostClientId зарезервированы для пакета «Для всех»
 * (awareness), чтобы не разъезжались модели.
 */
export type CanvasVideoState = {
  activeId: string | null;
  playingId: string | null;
  t: number;
  duration: number;
  volume: number;
  muted: boolean;
  rate: number;
  /** Пакет «Для всех»: сейчас всегда false. */
  shared: boolean;
  hostClientId: number | null;
};

const DEFAULT_STATE: CanvasVideoState = {
  activeId: null,
  playingId: null,
  t: 0,
  duration: 0,
  volume: 1,
  muted: false,
  rate: 1,
  shared: false,
  hostClientId: null,
};

let state: CanvasVideoState = { ...DEFAULT_STATE };
const listeners = new Set<() => void>();
const elements = new Map<string, HTMLVideoElement>();

function emit() {
  for (const fn of listeners) fn();
}

function setState(patch: Partial<CanvasVideoState>) {
  state = { ...state, ...patch };
  emit();
}

export function getCanvasVideoState(): CanvasVideoState {
  return state;
}

export function subscribeCanvasVideo(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function videoOriginalSrc(canvasId: string, assetId: string): string {
  return `/api/canvas/${canvasId}/assets/${encodeURIComponent(assetId)}?original=1`;
}

export function videoPosterSrc(canvasId: string, assetId: string): string {
  return `/api/canvas/${canvasId}/assets/${encodeURIComponent(assetId)}`;
}

export function formatVideoTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  const ss = String(r).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function applyLocalMedia(el: HTMLVideoElement) {
  el.volume = state.volume;
  el.muted = state.muted;
  el.playbackRate = state.rate;
}

function syncFrom(el: HTMLVideoElement, id: string) {
  if (state.activeId !== id && state.playingId !== id) return;
  const duration = Number.isFinite(el.duration) ? el.duration : state.duration;
  setState({
    t: el.currentTime || 0,
    duration,
    playingId: el.paused ? (state.playingId === id ? null : state.playingId) : id,
  });
}

export function attachCanvasVideo(id: string, el: HTMLVideoElement): () => void {
  const prev = elements.get(id);
  if (prev && prev !== el) detachCanvasVideo(id);
  elements.set(id, el);
  applyLocalMedia(el);
  const onTime = () => syncFrom(el, id);
  const onMeta = () => syncFrom(el, id);
  const onPlay = () => {
    for (const [other, oel] of elements) {
      if (other !== id && !oel.paused) oel.pause();
    }
    setState({ activeId: id, playingId: id, duration: Number.isFinite(el.duration) ? el.duration : state.duration, t: el.currentTime || 0 });
  };
  const onPause = () => {
    if (state.playingId === id) setState({ playingId: null, t: el.currentTime || 0 });
  };
  const onEnded = () => {
    if (state.playingId === id) setState({ playingId: null, t: el.currentTime || 0 });
  };
  el.addEventListener("timeupdate", onTime);
  el.addEventListener("durationchange", onMeta);
  el.addEventListener("loadedmetadata", onMeta);
  el.addEventListener("play", onPlay);
  el.addEventListener("pause", onPause);
  el.addEventListener("ended", onEnded);
  return () => {
    el.removeEventListener("timeupdate", onTime);
    el.removeEventListener("durationchange", onMeta);
    el.removeEventListener("loadedmetadata", onMeta);
    el.removeEventListener("play", onPlay);
    el.removeEventListener("pause", onPause);
    el.removeEventListener("ended", onEnded);
    if (elements.get(id) === el) elements.delete(id);
    if (state.activeId === id || state.playingId === id) {
      setState({
        activeId: state.activeId === id ? null : state.activeId,
        playingId: state.playingId === id ? null : state.playingId,
      });
    }
  };
}

export function detachCanvasVideo(id: string) {
  const el = elements.get(id);
  if (el && !el.paused) el.pause();
  elements.delete(id);
  if (state.activeId === id || state.playingId === id) {
    setState({
      activeId: state.activeId === id ? null : state.activeId,
      playingId: state.playingId === id ? null : state.playingId,
    });
  }
}

export function activateCanvasVideo(id: string) {
  const el = elements.get(id);
  setState({
    activeId: id,
    duration: el && Number.isFinite(el.duration) ? el.duration : state.duration,
    t: el ? el.currentTime || 0 : state.t,
  });
}

export async function playCanvasVideo(id: string) {
  const el = elements.get(id);
  if (!el) return;
  for (const [other, oel] of elements) {
    if (other !== id && !oel.paused) oel.pause();
  }
  applyLocalMedia(el);
  setState({ activeId: id, playingId: id });
  try {
    await el.play();
  } catch {
    setState({ playingId: null });
  }
}

export function pauseCanvasVideo(id?: string) {
  const target = id ?? state.playingId ?? state.activeId;
  if (!target) return;
  const el = elements.get(target);
  if (el && !el.paused) el.pause();
  else if (state.playingId === target) setState({ playingId: null });
}

export function toggleCanvasVideo(id: string) {
  const el = elements.get(id);
  if (!el) return;
  if (state.playingId === id && !el.paused) pauseCanvasVideo(id);
  else void playCanvasVideo(id);
}

export function seekCanvasVideo(id: string, t: number) {
  const el = elements.get(id);
  if (!el) return;
  const dur = Number.isFinite(el.duration) ? el.duration : state.duration;
  const next = Math.max(0, Math.min(dur || t, t));
  el.currentTime = next;
  setState({ activeId: id, t: next, duration: dur || state.duration });
}

export function setCanvasVideoVolume(volume: number) {
  const v = Math.max(0, Math.min(1, volume));
  setState({ volume: v, muted: v === 0 ? true : false });
  for (const el of elements.values()) applyLocalMedia(el);
}

export function setCanvasVideoMuted(muted: boolean) {
  setState({ muted });
  for (const el of elements.values()) applyLocalMedia(el);
}

export async function requestCanvasVideoFullscreen(id: string) {
  const el = elements.get(id);
  if (!el) return;
  el.controls = true;
  const req = el.requestFullscreen?.bind(el) || (el as HTMLVideoElement & { webkitRequestFullscreen?: () => Promise<void> }).webkitRequestFullscreen?.bind(el);
  try {
    await req?.();
  } catch {
    /* браузер отказал — контролы панели остаются */
  }
  const onEnd = () => {
    el.controls = false;
    document.removeEventListener("fullscreenchange", onEnd);
  };
  document.addEventListener("fullscreenchange", onEnd);
}

/** Сброс для тестов. */
export function resetCanvasVideoForTests() {
  for (const el of elements.values()) {
    try {
      el.pause();
    } catch {
      /* ignore */
    }
  }
  elements.clear();
  state = { ...DEFAULT_STATE };
  emit();
}
