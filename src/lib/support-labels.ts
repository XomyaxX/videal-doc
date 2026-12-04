// Client-safe labels (без prisma). Источник истины для значений — здесь; support.ts реэкспортирует.
export const SUPPORT_CATEGORIES = { pc: "ПК", server: "Сервер", crm: "CRM", site: "Сайт", network: "Сеть", other: "Прочее" } as const;
export const SUPPORT_PRIORITIES = { low: "Низкий", normal: "Обычный", high: "Высокий" } as const;
export const SUPPORT_STATUSES = {
  open: { label: "Открыта", tone: "wait" },
  in_progress: { label: "В работе", tone: "warn" },
  waiting: { label: "Ожидание", tone: "draft" },
  done: { label: "Выполнена", tone: "ok" },
  cancelled: { label: "Отменена", tone: "bad" },
} as const;
