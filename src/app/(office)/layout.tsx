import { AppShell } from "@/components/AppShell";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { orgNameShort } from "@/lib/org";
import { PushSubscribe } from "@/components/PushSubscribe";
import { PresencePing } from "@/components/PresencePing";
import { NotifySounds } from "@/components/NotifySounds";
import { chatUnreadTotal } from "@/lib/chat-server";
import { fmtYmdRu } from "@/lib/suspension";
import { supportBadge, supportEnabled } from "@/lib/support";
import { canUseWorkBoard } from "@/lib/work-board";
import { canvasAccess } from "@/lib/canvas";

export const dynamic = "force-dynamic";

export default async function OfficeLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [unread, chatUnread, me, prodTaskCount, supportCount] = await Promise.all([
    prisma.notification.count({
      where: { userId: user.id, readAt: null },
    }),
    chatUnreadTotal(user.id),
    prisma.user.findUnique({ where: { id: user.id }, select: { soundAlerts: true } }),
    prisma.task.count({
      where: {
        deletedAt: null,
        status: { in: ["todo", "wip", "revise", "blocked", "done"] },
        OR: [{ assigneeId: user.id }, { helperId: user.id }],
      },
    }),
    supportBadge(user),
  ]);
  const org = await prisma.organization.findFirst({ select: { shortName: true, name: true } });
  return (
    <AppShell
      user={user}
      unread={unread}
      chatUnread={chatUnread}
      orgShort={orgNameShort(org)}
      prodTaskCount={prodTaskCount}
      supportEnabled={supportEnabled()}
      supportCount={supportCount}
      showWorkBoard={await canUseWorkBoard(user)}
      showCanvas={(await canvasAccess(user)).view}
    >
      <PushSubscribe />
      <PresencePing />
      <NotifySounds enabled={me?.soundAlerts !== false} />
      {user.suspension ? (
        <div className="mb-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          <b>
            Вы отстранены от работы с {fmtYmdRu(user.suspension.fromYmd)} по {fmtYmdRu(user.suspension.toYmd)}.
          </b>{" "}
          {user.suspension.reason ? <>Причина: {user.suspension.reason}. </> : null}
          Отметки прихода/ухода недоступны.
          {user.suspension.readOnly ? " Доступен только просмотр." : ""}
        </div>
      ) : null}
      {children}
    </AppShell>
  );
}
