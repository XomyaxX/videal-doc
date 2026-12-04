import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canvasAccess, listCanvasFiles } from "@/lib/canvas";
import { prisma } from "@/lib/prisma";
import { CanvasList } from "./CanvasList";

export const dynamic = "force-dynamic";

export default async function CanvasListPage() {
  const user = await requireUser();
  const access = await canvasAccess(user);
  if (!access.view) notFound();
  const [files, trash, departments, tasks] = await Promise.all([
    listCanvasFiles(user, {}),
    listCanvasFiles(user, { trash: true }),
    prisma.department.findMany({ where: { deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.workBoardTask.findMany({
      where: { deletedAt: null },
      select: { id: true, title: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      take: 500,
    }),
  ]);
  return (
    <CanvasList
      initial={files}
      initialTrash={trash}
      access={access}
      departments={departments}
      tasks={tasks}
      meId={user.id}
      myDepartmentName={user.departmentId ? (user.departmentName ?? "") : null}
    />
  );
}
