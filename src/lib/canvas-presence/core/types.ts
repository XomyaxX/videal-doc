/** Поля awareness — SCHEMA v1.2 §2.4 (канон у интегратора; здесь — зеркало для клиента). */
export interface PresenceUser { id: string; name: string; color: string; avatar: string | null }
/** Мировые координаты холста (дизайн) или координаты сцены Excalidraw (мудборд). */
export interface PresenceCursor { x: number; y: number; pageId?: string }
/** Видимая область: x/y — левый верхний угол в мировых координатах, w/h — размер в мировых единицах, zoom — масштаб. */
export interface PresenceViewport { x: number; y: number; zoom: number; w: number; h: number; pageId?: string }
/** v1.1.3: живое перетаскивание — только отображение. */
export interface PresenceDrag { nodeIds: string[]; dx: number; dy: number }

export interface AwarenessState {
  user?: PresenceUser;
  cursor?: PresenceCursor | null;
  selection?: string[];
  selectionMore?: number;
  viewport?: PresenceViewport | null;
  following?: string | null;
  drag?: PresenceDrag | null;
}

/** Минимальный интерфейс y-protocols Awareness (ядро не тянет зависимость). */
export interface AwarenessLike {
  clientID: number;
  getLocalState(): Record<string, unknown> | null;
  setLocalState(s: Record<string, unknown> | null): void;
  getStates(): Map<number, Record<string, unknown>>;
  on(ev: "change", cb: (changes: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => void): void;
  off(ev: "change", cb: (changes: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => void): void;
}

/** Участник глазами UI. */
export interface Peer {
  clientId: number;
  user: PresenceUser;
  cursor: PresenceCursor | null;
  /** Курсор показывать (есть и двигался < hideAfterMs назад). */
  cursorVisible: boolean;
  selection: string[];
  selectionMore: number;
  viewport: PresenceViewport | null;
  following: string | null;
  drag: PresenceDrag | null;
  /** Когда курсор последний раз менялся (часы клиента, мс). */
  cursorAt: number;
}

/** Один пользователь может быть в нескольких вкладках — для аватаров схлопываем по user.id. */
/** active — хотя бы одна вкладка двигала курсор за последние 30 с (точка «онлайн» на аватаре, макет `.dot-online`). */
export interface PeerUser { user: PresenceUser; clientIds: number[]; following: string | null; active?: boolean }
