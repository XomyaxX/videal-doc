import type { Prisma } from "@prisma/client";

export const REMOTE_LOG_LIMIT = 5000;

export const REMOTE_ACTION_LABEL: Record<string, string> = {
  login: "Вход",
  "library.file.view": "Открыл файл хранилища",
  "library.file.download": "Скачал файл хранилища",
  "file.view": "Открыл документ",
  "file.download": "Скачал документ",
  "library.share.on": "Включил публичную ссылку",
  "library.share.off": "Выключил публичную ссылку",
  "data.file.view": "Открыл файл Data",
  "data.file.download": "Скачал файл Data",
  "data.file.put": "Записал файл в Data",
  "data.folder": "Создал папку в Data",
  "data.rename": "Переименовал в Data",
  "data.trash": "Перенёс в корзину Data",
  "data.restore": "Восстановил из корзины Data",
  "data.links.view": "Смотрел связи .blend",
  "data.related.zip": "Скачал связанные файлы Data",
  "data.related.restore": "Вернул архив связанных Data",
  "data.related.restore.preview": "Загрузил архив связанных Data на превью",
  "data.related.version.restore": "Вернул версию файла Data",
};

/** Фильтр-только: в AuditLog не пишется. Старые одиночные пункты не заменяются. */
export const REMOTE_ARCHIVE_WORK_ACTION = "data.archive.work";

export const REMOTE_ACTION_GROUPS: Record<string, readonly string[]> = {
  [REMOTE_ARCHIVE_WORK_ACTION]: [
    "data.related.zip",
    "data.file.put",
    "data.related.restore",
    "data.related.restore.preview",
  ],
};

export const REMOTE_FILTER_LABEL: Record<string, string> = {
  [REMOTE_ARCHIVE_WORK_ACTION]: "Работа с архивом Data",
  ...REMOTE_ACTION_LABEL,
};

export function resolveRemoteLogActions(actionRaw: string): string[] {
  const action = (actionRaw || "").trim();
  if (REMOTE_ACTION_GROUPS[action]) return [...REMOTE_ACTION_GROUPS[action]];
  if (REMOTE_ACTION_LABEL[action]) return [action];
  return [];
}

export function parseRemoteLogFilters(sp: { user?: string; q?: string; action?: string }) {
  const userId = (sp.user || "").trim();
  const q = (sp.q || "").trim().slice(0, 80);
  const actionRaw = (sp.action || "").trim();
  const action = REMOTE_FILTER_LABEL[actionRaw] ? actionRaw : "";
  return { userId, q, action };
}

export function remoteLogWhere(opts: { userId?: string; q?: string; action?: string }): Prisma.AuditLogWhereInput {
  const userId = (opts.userId || "").trim();
  const q = (opts.q || "").trim().slice(0, 80);
  const actions = resolveRemoteLogActions(opts.action || "");
  const qLower = q.toLocaleLowerCase("ru");
  const qActionMatches: Prisma.AuditLogWhereInput[] = [];
  if (q) {
    for (const [code, label] of Object.entries(REMOTE_ACTION_LABEL)) {
      if (label.toLocaleLowerCase("ru").includes(qLower)) qActionMatches.push({ action: code });
    }
    for (const [group, codes] of Object.entries(REMOTE_ACTION_GROUPS)) {
      const glabel = REMOTE_FILTER_LABEL[group] || "";
      if (glabel.toLocaleLowerCase("ru").includes(qLower)) {
        qActionMatches.push({ action: { in: [...codes] } });
      }
    }
  }
  return {
    AND: [
      { user: { role: { code: "remote" } } },
      userId ? { userId } : {},
      actions.length === 0 ? {} : actions.length === 1 ? { action: actions[0] } : { action: { in: actions } },
      q
        ? {
            OR: [
              { details: { contains: q } },
              { ip: { contains: q } },
              { action: { contains: q } },
              { entity: { contains: q } },
              { entityId: { contains: q } },
              { user: { lastName: { contains: q } } },
              { user: { firstName: { contains: q } } },
              { user: { login: { contains: q } } },
              ...qActionMatches,
            ],
          }
        : {},
    ],
  };
}

export function remoteLogTxtHref(opts: { user?: string; q?: string; action?: string }) {
  const p = new URLSearchParams();
  if (opts.user) p.set("user", opts.user);
  if (opts.q) p.set("q", opts.q);
  if (opts.action) p.set("action", opts.action);
  const s = p.toString();
  return s ? `/api/admin/remote-log?${s}` : "/api/admin/remote-log";
}
