export type BlendLinkKind = "library" | "image" | "file" | "note" | "dir";

export type BlendLink = {
  /** Путь внутри Data; для «вне Data» — исходный путь из .blend. */
  rel: string;
  name: string;
  kind: BlendLinkKind;
  exists: boolean;
  size: number;
  /** Через какой .blend пришла связь (пусто — из главного файла). */
  via?: string;
  /** Как путь записан в .blend. */
  raw?: string;
  /** Путь вне папки Data (ноутбук, другой диск) — не скачивается. */
  outside?: boolean;
  /** UDIM / секвенция: сколько файлов найдено на диске. */
  seq?: number;
  /** UDIM / секвенция: сколько ожидалось. */
  seqWanted?: number;
};

export type BlendNote = {
  rel: string;
  name: string;
  text: string;
};

export type BlendLinksInfo = {
  rel: string;
  scannedAt: string;
  pending?: boolean;
  links: BlendLink[];
  notes: BlendNote[];
  error?: string;
  /** Сколько файлов в архиве всего (главный + связанные). */
  zipCount?: number;
  /** Сколько связанных (без главного). */
  zipRelated?: number;
  zipBytes?: number;
  zipCapped?: boolean;
  /** Главный файл входит в архив. */
  zipMain?: boolean;
  /** Чем прочитаны связи: blender (bpy) или regex (запасной поиск строк). */
  engine?: "blender" | "regex" | "mixed";
  /** Сколько .blend обойдено (главный + вложенные). */
  blends?: number;
};
