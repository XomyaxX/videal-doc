import { asSize } from "./file-size";
import { prisma } from "./prisma";
import { fullName } from "./names";
import { userCan } from "./types";
import type { SessionUser } from "./types";
import type { Prisma } from "@prisma/client";
import {
  PIPE_MANAGER_STATUSES,
  PIPE_WORKER_STATUSES,
  defaultPipeDept,
  isPipeDept,
  isPipeManager,
  pipeLiveStatus,
  pipeProgress,
  userPipeDepts,
  type PipeDept,
} from "./pipe-board";

export type PipeDeskPayload = {
  dept: PipeDept;
  depts: PipeDept[];
  manager: boolean;
  me: string;
  people: { id: string; name: string }[];
  projects: {
    id: string;
    name: string;
    dept: string;
    published: boolean;
    pct: number;
    chapters: { id: string; name: string; pct: number }[];
    groups: { id: string; name: string; chapterId: string | null; memberIds: string[]; members: { id: string; name: string }[] }[];
    workers: { id: string; name: string }[];
    tasks: {
      id: string;
      title: string;
      status: string;
      brief: string;
      projectUrl: string;
      startsAt: string | null;
      dueAt: string | null;
      assigneeId: string | null;
      assigneeName: string | null;
      assigneeIds: string[];
      assigneeNames: string[];
      chapterId: string | null;
      groupId: string | null;
      files: { id: string; name: string; mimeType: string; size?: number }[];
    }[];
  }[];
};

type PipeTaskRow = {
  id: string;
  title: string;
  status: string;
  brief: string;
  projectUrl: string;
  startsAt: Date | null;
  dueAt: Date | null;
  assigneeId: string | null;
  helperId: string | null;
  pipeChapterId: string | null;
  pipeGroupId: string | null;
  assignee: { lastName: string; firstName: string; middleName: string | null } | null;
  helper: { lastName: string; firstName: string; middleName: string | null } | null;
  crew: { user: { id: string; lastName: string; firstName: string; middleName: string | null } }[];
  files: { id: string; originalName: string; mimeType: string; size?: number | bigint }[];
};

function serializePipeTask(t: PipeTaskRow): PipeDeskPayload["projects"][number]["tasks"][number] {
  const crew = t.crew.length
    ? t.crew.map((c) => ({ id: c.user.id, name: fullName(c.user) }))
    : [
        t.assignee ? { id: t.assigneeId as string, name: fullName(t.assignee) } : null,
        t.helper && t.helperId !== t.assigneeId ? { id: t.helperId as string, name: fullName(t.helper) } : null,
      ].filter((x): x is { id: string; name: string } => Boolean(x));
  const seen = new Set<string>();
  const people = crew.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
  return {
    id: t.id,
    title: t.title,
    status: pipeLiveStatus(t.status),
    brief: t.brief,
    projectUrl: t.projectUrl,
    startsAt: t.startsAt ? t.startsAt.toISOString() : null,
    dueAt: t.dueAt ? t.dueAt.toISOString() : null,
    assigneeId: people[0]?.id || t.assigneeId,
    assigneeName: people.map((p) => p.name).join(", ") || null,
    assigneeIds: people.map((p) => p.id),
    assigneeNames: people.map((p) => p.name),
    chapterId: t.pipeChapterId,
    groupId: t.pipeGroupId,
    files: t.files.map((f) => ({ id: f.id, name: f.originalName, mimeType: f.mimeType || "", size: asSize(f.size ?? 0) })),
  };
}

export async function loadPipeDesk(user: SessionUser, rawDept?: string | null): Promise<PipeDeskPayload> {
  const manager = isPipeManager(user);
  const allowed = userPipeDepts(user);
  const raw = rawDept || defaultPipeDept(user);
  const dept: PipeDept = isPipeDept(raw) && allowed.includes(raw) ? raw : allowed[0] || "mult";
  const projects = await prisma.pipeProject.findMany({
    where: { dept, completedAt: null, ...(manager ? {} : { published: true }) },
    orderBy: { createdAt: "asc" },
    include: {
      chapters: { orderBy: { sortOrder: "asc" } },
      groups: {
        orderBy: { sortOrder: "asc" },
        include: {
          members: {
            include: { user: { select: { id: true, lastName: true, firstName: true, middleName: true } } },
          },
        },
      },
      workers: {
        include: { user: { select: { id: true, lastName: true, firstName: true, middleName: true } } },
      },
      tasks: {
        where: { deletedAt: null },
        include: {
          assignee: { select: { lastName: true, firstName: true, middleName: true } },
          helper: { select: { lastName: true, firstName: true, middleName: true } },
          crew: {
            include: { user: { select: { id: true, lastName: true, firstName: true, middleName: true } } },
          },
          files: { orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }], select: { id: true, originalName: true, mimeType: true, size: true } },
        },
      },
    },
  });
  const people = await prisma.user.findMany({
    where: { deletedAt: null, status: "active" },
    select: { id: true, lastName: true, firstName: true, middleName: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return {
    dept,
    depts: allowed,
    manager,
    me: user.id,
    people: people.map((p) => ({ id: p.id, name: fullName(p) })),
    projects: projects.map((p) => ({
      id: p.id,
      name: p.name,
      dept: p.dept,
      published: p.published,
      pct: pipeProgress(p.tasks),
      chapters: p.chapters.map((c) => ({
        id: c.id,
        name: c.name,
        pct: pipeProgress(p.tasks.filter((t) => t.pipeChapterId === c.id)),
      })),
      groups: p.groups.map((g) => ({
        id: g.id,
        name: g.name,
        chapterId: g.chapterId,
        memberIds: g.members.map((m) => m.userId),
        members: g.members.map((m) => ({ id: m.user.id, name: fullName(m.user) })),
      })),
      workers: p.workers.map((w) => ({ id: w.user.id, name: fullName(w.user) })),
      tasks: p.tasks.map((t) => serializePipeTask(t)),
    })),
  };
}

/** Условия «задача моя» для pipe-задачи (assignee / helper / crew). */
export function pipeMineWhere(userId: string): Prisma.TaskWhereInput[] {
  return [{ assigneeId: userId }, { helperId: userId }, { crew: { some: { userId } } }];
}

/**
 * Prisma-условие видимости pipe-задач — те же правила, что canAccessPipeTask,
 * плюс только активные (не завершённые) проекты и не удалённые задачи.
 * scope "mine" — только свои; "dept" — свои + проекты доступных отделов.
 */
export function pipeTaskWhere(user: SessionUser, scope: "mine" | "dept" | "all" = "mine"): Prisma.TaskWhereInput {
  const manager = isPipeManager(user);
  const projectBase: Prisma.PipeProjectWhereInput = {
    completedAt: null,
    ...(manager ? {} : { published: true }),
  };
  const mine = pipeMineWhere(user.id);
  if (scope === "mine") {
    return { kind: "pipe", deletedAt: null, pipeProject: { is: projectBase }, OR: mine };
  }
  const depts = userPipeDepts(user);
  return {
    kind: "pipe",
    deletedAt: null,
    OR: [
      { pipeProject: { is: projectBase }, OR: mine },
      { pipeProject: { is: { ...projectBase, dept: { in: depts } } } },
    ],
  };
}

/** Единая проверка смены статуса pipe-задачи (Пайплайн и Доска). Возвращает patch или ошибку. */
export function pipeStatusPatch(
  manager: boolean,
  rawStatus: string,
  task: { startsAt: Date | null },
  startsAtOverride?: Date | null,
): { error: string } | { data: { status: string; startsAt?: Date } } {
  const status = rawStatus === "appoint" ? "todo" : rawStatus;
  const allowed = manager ? PIPE_MANAGER_STATUSES : PIPE_WORKER_STATUSES;
  if (!(allowed as readonly string[]).includes(status)) return { error: "Этот статус недоступен" };
  const data: { status: string; startsAt?: Date } = { status };
  if (status === "wip") {
    const now = new Date();
    const start = startsAtOverride ?? task.startsAt;
    if (!start || now < start) data.startsAt = now;
  }
  return { data };
}

/** Смена статуса pipe-задачи из Доски / Моих задач — права как в /api/prod/pipeline updateTask. */
export async function applyPipeStatus(user: SessionUser, taskId: string, rawStatus: string) {
  const task = await prisma.task.findUnique({ where: { id: taskId }, include: { crew: true } });
  if (!task || task.kind !== "pipe") throw new Error("Нет задачи");
  if (task.deletedAt) throw new Error("Задача удалена — сначала восстановите");
  if (!(await canAccessPipeTask(user, taskId))) throw new Error("Нет права");
  const manager = isPipeManager(user);
  const work =
    task.assigneeId === user.id || task.helperId === user.id || task.crew.some((c) => c.userId === user.id);
  if (!manager && !work && !userCan(user, "prod.work")) throw new Error("Нет права");
  const res = pipeStatusPatch(manager, rawStatus, task);
  if ("error" in res) throw new Error(res.error);
  await prisma.task.update({ where: { id: taskId }, data: res.data });
}

export type DoneProject = {
  id: string;
  name: string;
  dept: string;
  published: boolean;
  pct: number;
  taskCount: number;
  completedAt: string | null;
  completedBy: string | null;
  hasReport: boolean;
  episodeName: string | null;
};

/** Проекты пайплайна: завершённые (и, для менеджера, активные — чтобы их можно было завершить). */
export async function loadDoneProjects(user: SessionUser): Promise<{ manager: boolean; done: DoneProject[]; active: DoneProject[] }> {
  const manager = isPipeManager(user);
  const depts = userPipeDepts(user);
  const rows = await prisma.pipeProject.findMany({
    where: {
      dept: { in: depts },
      ...(manager ? {} : { published: true, completedAt: { not: null } }),
    },
    orderBy: [{ completedAt: "desc" }, { createdAt: "asc" }],
    include: {
      tasks: { where: { deletedAt: null }, select: { status: true, deletedAt: true } },
      episode: { select: { code: true, name: true } },
    },
  });
  const ids = [...new Set(rows.map((r) => r.completedById).filter(Boolean) as string[])];
  const users = ids.length
    ? await prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, lastName: true, firstName: true, middleName: true },
      })
    : [];
  const names = new Map(users.map((u) => [u.id, fullName(u)]));
  const ser = (p: (typeof rows)[number]): DoneProject => ({
    id: p.id,
    name: p.name,
    dept: p.dept,
    published: p.published,
    pct: pipeProgress(p.tasks),
    taskCount: p.tasks.length,
    completedAt: p.completedAt ? p.completedAt.toISOString() : null,
    completedBy: p.completedById ? names.get(p.completedById) || null : null,
    hasReport: !!p.reportPath,
    episodeName: p.episode ? `${p.episode.code} · ${p.episode.name}` : null,
  });
  return {
    manager,
    done: rows.filter((r) => r.completedAt).map(ser),
    active: manager ? rows.filter((r) => !r.completedAt).map(ser) : [],
  };
}

export async function canAccessPipeTask(user: SessionUser, taskId: string) {
  if (!userCan(user, "prod.view")) return false;
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: { pipeProject: true, crew: true },
  });
  if (!task || task.kind !== "pipe" || !task.pipeProject) return false;
  const manager = isPipeManager(user);
  if (task.assigneeId === user.id || task.helperId === user.id || task.crew.some((c) => c.userId === user.id)) return true;
  if (!manager && !task.pipeProject.published) return false;
  return manager || userPipeDepts(user).includes(task.pipeProject.dept as PipeDept);
}

export async function loadPipeTaskSheet(user: SessionUser, taskId: string) {
  if (!(await canAccessPipeTask(user, taskId))) return null;
  const manager = isPipeManager(user);
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: {
      pipeProject: {
        include: {
          chapters: { orderBy: { sortOrder: "asc" } },
          groups: {
            orderBy: { sortOrder: "asc" },
            include: {
              members: {
                include: { user: { select: { id: true, lastName: true, firstName: true, middleName: true } } },
              },
            },
          },
          workers: {
            include: { user: { select: { id: true, lastName: true, firstName: true, middleName: true } } },
          },
        },
      },
      assignee: { select: { lastName: true, firstName: true, middleName: true } },
      helper: { select: { lastName: true, firstName: true, middleName: true } },
      crew: {
        include: { user: { select: { id: true, lastName: true, firstName: true, middleName: true } } },
      },
      files: { orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }], select: { id: true, originalName: true, mimeType: true, size: true } },
    },
  });
  if (!task || task.kind !== "pipe" || !task.pipeProject) return null;
  if (task.deletedAt && !manager) return null;
  const p = task.pipeProject;
  const people = await prisma.user.findMany({
    where: { deletedAt: null, status: "active" },
    select: { id: true, lastName: true, firstName: true, middleName: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  const serialized = serializePipeTask(task);
  return {
    manager,
    me: user.id,
    people: people.map((u) => ({ id: u.id, name: fullName(u) })),
    project: {
      id: p.id,
      name: p.name,
      dept: p.dept,
      published: p.published,
      pct: 0,
      chapters: p.chapters.map((c) => ({ id: c.id, name: c.name, pct: 0 })),
      groups: p.groups.map((g) => ({
        id: g.id,
        name: g.name,
        chapterId: g.chapterId,
        memberIds: g.members.map((m) => m.userId),
        members: g.members.map((m) => ({ id: m.user.id, name: fullName(m.user) })),
      })),
      workers: p.workers.map((w) => ({ id: w.user.id, name: fullName(w.user) })),
      tasks: [serialized],
    },
    task: serialized,
  };
}
