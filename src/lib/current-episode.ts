import { prisma } from "./prisma";
import { userPipelineKinds } from "./prod-kinds";
import type { SessionUser } from "./types";

export async function currentEpisodeId(user?: SessionUser | null): Promise<string | null> {
  const kinds = user ? userPipelineKinds(user) : (["e02", "ai"] as const);
  const kindFilter = kinds.length ? { show: { pipelineKind: { in: [...kinds] } } } : { id: "__none__" };

  if (user) {
    const row = await prisma.user.findUnique({ where: { id: user.id }, select: { currentEpisodeId: true } });
    if (row?.currentEpisodeId) {
      const mine = await prisma.episode.findFirst({
        where: { id: row.currentEpisodeId, ...kindFilter },
        select: {
          id: true,
          _count: { select: { scenes: true, assets: true } },
          pipeProjects: { where: { tasks: { some: { deletedAt: null } } }, select: { id: true }, take: 1 },
        },
      });
      // Skip "empty" manual choice (0 scenes, 0 assets, no PipeProject with live tasks) → fall through to pipe fallback
      if (mine && (mine._count.scenes > 0 || mine._count.assets > 0 || mine.pipeProjects.length > 0)) return mine.id;
    }
  }

  // Fallback: episode linked to the active mult PipeProject that has live tasks (e.g. «Серия 1» → E01)
  const pp = await prisma.pipeProject.findFirst({
    where: {
      dept: "mult",
      completedAt: null,
      episodeId: { not: null },
      episode: kindFilter,
      tasks: { some: { deletedAt: null } },
    },
    orderBy: { createdAt: "asc" },
    select: { episodeId: true },
  });
  if (pp?.episodeId) return pp.episodeId;

  const s = await prisma.appSettings.findUnique({ where: { id: "default" } });
  if (s?.currentEpisodeId) {
    const ok = await prisma.episode.findFirst({
      where: { id: s.currentEpisodeId, ...kindFilter },
      select: { id: true },
    });
    if (ok) return ok.id;
  }

  const first = await prisma.episode.findFirst({
    where: kindFilter,
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  return first?.id ?? null;
}

export function taskScopeKey(opts: {
  stage: string;
  shotId?: string | null;
  assetId?: string | null;
  sceneId?: string | null;
  episodeId?: string | null;
}) {
  if (opts.shotId) return `shot:${opts.shotId}:${opts.stage}`;
  if (opts.assetId) return `asset:${opts.assetId}:${opts.stage}`;
  if (opts.sceneId) return `scene:${opts.sceneId}:${opts.stage}`;
  if (opts.episodeId) return `episode:${opts.episodeId}:${opts.stage}`;
  return "";
}
