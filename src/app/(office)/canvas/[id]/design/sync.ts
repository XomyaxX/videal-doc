/**
 * Синхронизация дизайн-файла (engine=yjs) в браузере.
 *  • REST (этап 2, CONTRACT-realtime.md): GET /api/canvas/:id/doc (octet-stream) при открытии; локальные update копятся
 *    и через debounce 1,5 с уходят PUT (Y.mergeUpdates). Версию из ответа PUT клиент не использует (409 для yjs нет).
 *    Пока нет WS — раз в 10 с подтягиваем состояние с сервера (вторая вкладка/коллега), origin REMOTE → вне undo.
 *  • WS (этап 5, если на странице задан wsUrl): HocuspocusProvider к сайдкару /canvas-ws по cookie vd_session —
 *    правки сразу у всех; REST остаётся запасным путём при обрыве. «canvas:revoked» → только просмотр + сообщение.
 *  • Закрытие вкладки: несохранённое — navigator.sendBeacon (Blob без типа → POST /doc).
 */
import * as Y from "yjs";
import { REMOTE_ORIGIN } from "@/lib/canvas-ydoc";

export type SaveState = "loading" | "saved" | "saving" | "error" | "readonly" | "revoked";

type Opts = {
  fileId: string;
  doc: Y.Doc;
  canEdit: boolean;
  wsUrl?: string | null;
  onState: (s: SaveState, detail?: string) => void;
  onLive?: (live: { connected: boolean; readOnly: boolean }) => void;
  /** SCHEMA §2.2 v1.1.2: документ больше порога (8 МБ) — неблокирующее предупреждение. */
  onSizeWarning?: (w: { docSize: number; warnAt: number }) => void;
  /** SCHEMA v1.1.3: живое перетаскивание других участников (awareness `drag`), только для отрисовки. */
  onPeerDrags?: (drags: DragState[]) => void;
  /** п.5 (13.11): провайдер создан — awareness doc-комнаты доступна для курсоров/«следовать» (canvas-presence). */
  onAwarenessReady?: () => void;
  /** п.6 (13.11): сайдкар 0.2.x разослал «comments-changed» — перечитать комментарии (без ожидания опроса 10 с). */
  onCommentsChanged?: () => void;
};

/** awareness-поле `drag` (SCHEMA §2.2/§4 v1.1.3): смещение в мировых координатах; в Y.Doc не попадает. */
export type DragState = { nodeIds: string[]; dx: number; dy: number };
const DRAG_THROTTLE_MS = 33; // ≈ 30 Гц

function validDrag(v: unknown): DragState | null {
  const d = v as Partial<DragState> | null;
  if (!d || !Array.isArray(d.nodeIds) || !Number.isFinite(d.dx) || !Number.isFinite(d.dy)) return null;
  const ids = d.nodeIds.filter((x): x is string => typeof x === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(x)).slice(0, 1000);
  return ids.length ? { nodeIds: ids, dx: Number(d.dx), dy: Number(d.dy) } : null;
}

/** Порог предупреждения о размере doc.bin (SCHEMA §2.2 v1.1.2); сайдкар присылает свой warnAt — он главнее. */
export const DOC_SIZE_WARN_AT = 8 * 1024 * 1024;

const DEBOUNCE_MS = 1500;
const RETRY_MS = 5000;
const POLL_MS = 10_000;

export class DesignSync {
  private pending: Uint8Array[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private inflight = false;
  private destroyed = false;
  private state: SaveState = "loading";
  private provider: import("@hocuspocus/provider").HocuspocusProvider | null = null;
  private wsSynced = false;
  private wsUnsynced = 0;
  private readOnly = false;
  private lastError = "";

  constructor(private o: Opts) {
    this.readOnly = !o.canEdit;
    o.doc.on("update", this.onUpdate);
    window.addEventListener("pagehide", this.onHide);
    window.addEventListener("beforeunload", this.onBeforeUnload);
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  get url() {
    return `/api/canvas/${this.o.fileId}/doc`;
  }

  private set(s: SaveState, detail?: string) {
    this.state = s;
    this.o.onState(s, detail);
  }

  async load() {
    const res = await fetch(this.url, { cache: "no-store" });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(j.error || `Ошибка ${res.status}`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    Y.applyUpdate(this.o.doc, bytes, REMOTE_ORIGIN);
    if (bytes.byteLength >= DOC_SIZE_WARN_AT) this.o.onSizeWarning?.({ docSize: bytes.byteLength, warnAt: DOC_SIZE_WARN_AT });
    this.set(this.readOnly ? "readonly" : "saved");
    if (this.o.wsUrl) await this.connectWs(this.o.wsUrl);
    this.pollTimer = setInterval(() => void this.poll(), POLL_MS);
  }

  private async connectWs(url: string) {
    try {
      const { HocuspocusProvider } = await import("@hocuspocus/provider");
      if (this.destroyed) return;
      // относительный путь («/canvas-ws») → ws(s)://тот же хост: cookie vd_session уходит сама (same-origin)
      const abs = /^wss?:\/\//.test(url) ? url : `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${url.startsWith("/") ? url : `/${url}`}`;
      const p = new HocuspocusProvider({ url: abs, name: this.o.fileId, document: this.o.doc, token: "cookie" });
      this.provider = p;
      p.awareness?.on("change", this.onAwareness);
      this.o.onAwarenessReady?.();
      p.on("synced", ({ state }: { state: boolean }) => {
        this.wsSynced = state;
        this.afterWsChange();
      });
      p.on("unsyncedChanges", ({ number }: { number: number }) => {
        this.wsUnsynced = number;
        this.afterWsChange();
      });
      p.on("status", ({ status }: { status: string }) => {
        if (status !== "connected") this.wsSynced = false;
        this.o.onLive?.({ connected: status === "connected" && this.wsSynced, readOnly: this.readOnly });
        if (status !== "connected" && this.pending.length) this.schedule();
      });
      p.on("authenticationFailed", () => {
        this.wsSynced = false;
        this.o.onLive?.({ connected: false, readOnly: this.readOnly });
      });
      p.on("stateless", ({ payload }: { payload: string }) => {
        try {
          const m = JSON.parse(payload) as { type?: string; readOnly?: boolean; docSize?: unknown; warnAt?: unknown; bytes?: unknown };
          if (m.type === "canvas:docSizeWarning" && typeof m.docSize === "number") {
            this.o.onSizeWarning?.({ docSize: m.docSize, warnAt: typeof m.warnAt === "number" ? m.warnAt : DOC_SIZE_WARN_AT });
          } else if (m.type === "doc-size-warning" && typeof m.bytes === "number") {
            // прежнее имя события сайдкара (раунд 2, порог 50 МБ) — тоже показываем
            this.o.onSizeWarning?.({ docSize: m.bytes, warnAt: DOC_SIZE_WARN_AT });
          } else if (m.type === "comments-changed") this.o.onCommentsChanged?.();
          else if (m.type === "canvas:revoked") this.revoke("Доступ к файлу отозван");
          else if (m.type === "canvas:whoami" && m.readOnly && !this.readOnly) {
            this.readOnly = true;
            this.set("readonly", "Права понижены до просмотра");
            this.o.onLive?.({ connected: this.wsSynced, readOnly: true });
          }
        } catch {
          /* не наше */
        }
      });
    } catch (e) {
      console.warn("[canvas] WS недоступен, работаем через REST:", (e as Error).message);
    }
  }

  private onAwareness = () => {
    const aw = this.provider?.awareness;
    if (!aw || !this.o.onPeerDrags) return;
    const out: DragState[] = [];
    aw.getStates().forEach((st: { drag?: unknown }, clientId: number) => {
      if (clientId === aw.clientID) return;
      const d = validDrag(st.drag);
      if (d) out.push(d);
    });
    const key = JSON.stringify(out);
    if (key === this.lastPeerKey) return;
    this.lastPeerKey = key;
    this.o.onPeerDrags(out);
  };
  private lastPeerKey = "[]";
  private dragTimer: ReturnType<typeof setTimeout> | null = null;
  private dragPending: DragState | null = null;
  private dragSentAt = 0;

  /** Живое смещение своего перетаскивания → awareness (throttle ≈ 30 Гц); null — сразу (drop/отмена). */
  setDrag(d: DragState | null) {
    const aw = this.provider?.awareness;
    if (!aw) return;
    if (!d) {
      if (this.dragTimer) clearTimeout(this.dragTimer);
      this.dragTimer = null;
      this.dragPending = null;
      aw.setLocalStateField("drag", null);
      return;
    }
    this.dragPending = { nodeIds: d.nodeIds.slice(0, 1000), dx: Math.round(d.dx * 10) / 10, dy: Math.round(d.dy * 10) / 10 };
    const send = () => {
      this.dragTimer = null;
      if (!this.dragPending) return;
      this.dragSentAt = Date.now();
      aw.setLocalStateField("drag", this.dragPending);
    };
    const wait = DRAG_THROTTLE_MS - (Date.now() - this.dragSentAt);
    if (wait <= 0) send();
    else if (!this.dragTimer) this.dragTimer = setTimeout(send, wait);
  }

  private afterWsChange() {
    this.o.onLive?.({ connected: this.wsSynced, readOnly: this.readOnly });
    if (this.wsSynced && this.wsUnsynced === 0 && !this.inflight) {
      this.pending = []; // всё подтвердил сайдкар
      if (!this.readOnly && this.state !== "error") this.set("saved");
    }
  }

  private revoke(msg: string) {
    this.readOnly = true;
    this.pending = [];
    this.provider?.destroy();
    this.provider = null;
    this.wsSynced = false;
    this.set("revoked", msg);
    this.o.onLive?.({ connected: false, readOnly: true });
  }

  private onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === REMOTE_ORIGIN || origin === "init" || (this.provider && origin === this.provider)) return;
    if (this.readOnly) return;
    this.pending.push(update);
    this.set("saving");
    this.schedule();
  };

  private schedule(ms = DEBOUNCE_MS) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }

  /** Принудительно сохранить сейчас (перед экспортом PDF на сервере и т.п.). */
  async flush(): Promise<void> {
    this.timer = null;
    if (this.destroyed || this.readOnly || !this.pending.length) return;
    if (this.provider && this.wsSynced) {
      // идёт через WS; дождёмся подтверждения (afterWsChange очистит pending)
      if (this.wsUnsynced > 0) this.schedule(500);
      else this.pending = [];
      if (!this.pending.length) this.set("saved");
      return;
    }
    if (this.inflight) return this.schedule(300);
    const batch = this.pending.slice();
    const body = batch.length === 1 ? batch[0] : Y.mergeUpdates(batch);
    this.inflight = true;
    this.set("saving");
    try {
      const res = await fetch(this.url, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: body as BodyInit });
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        this.revoke(j.error || "Нет доступа к файлу");
        return;
      }
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || `Ошибка ${res.status}`);
      this.pending.splice(0, batch.length);
      this.lastError = "";
      if (this.pending.length) this.schedule(200);
      else this.set("saved");
    } catch (e) {
      this.lastError = (e as Error).message;
      this.set("error", this.lastError);
      this.schedule(RETRY_MS);
    } finally {
      this.inflight = false;
    }
  }

  private async poll() {
    if (this.destroyed || document.visibilityState !== "visible") return;
    if (this.provider && this.wsSynced) return; // живая синхронизация
    if (this.pending.length || this.inflight) return;
    try {
      const res = await fetch(this.url, { cache: "no-store" });
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        if (!this.readOnly || res.status !== 403) this.revoke("Доступ к файлу закрыт");
        return;
      }
      if (!res.ok) return;
      Y.applyUpdate(this.o.doc, new Uint8Array(await res.arrayBuffer()), REMOTE_ORIGIN);
    } catch {
      /* сеть — попробуем позже */
    }
  }

  private beacon() {
    if (this.readOnly || !this.pending.length) return;
    if (this.provider && this.wsSynced && this.wsUnsynced === 0) return;
    const body = Y.mergeUpdates(this.pending);
    try {
      if (navigator.sendBeacon(this.url, new Blob([body as BlobPart]))) this.pending = [];
    } catch {
      /* ignore */
    }
  }

  private onHide = () => this.beacon();
  private onVisibility = () => {
    if (document.visibilityState === "hidden") this.beacon();
  };
  private onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (this.pending.length && !this.readOnly) {
      this.beacon();
      if (this.pending.length) e.preventDefault();
    }
  };

  hasPending() {
    return this.pending.length > 0;
  }

  /** Awareness doc-комнаты для canvas-presence (null — без сайдкара / ещё не подключились). Поля drag/user не затираются. */
  get awareness(): import("@/lib/canvas-presence").AwarenessLike | null {
    return (this.provider?.awareness as unknown as import("@/lib/canvas-presence").AwarenessLike | undefined) ?? null;
  }

  get live() {
    return Boolean(this.provider && this.wsSynced);
  }

  destroy() {
    this.beacon();
    this.destroyed = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.o.doc.off("update", this.onUpdate);
    window.removeEventListener("pagehide", this.onHide);
    window.removeEventListener("beforeunload", this.onBeforeUnload);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.provider?.destroy();
  }
}
