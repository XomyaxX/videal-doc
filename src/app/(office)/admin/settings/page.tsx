import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { readPublicUrl } from "@/lib/public-url";
import { PageHeader } from "@/components/ui";
import { SettingsForm } from "./SettingsForm";
import { PublicUrlBlock } from "./PublicUrlBlock";
import { TestDelivery } from "./TestDelivery";
import { OfficeNetCard } from "./OfficeNetCard";
import { OfficeLanCard } from "./OfficeLanCard";
import { ChatKeyCard } from "./ChatKeyCard";
import { GateBgCard } from "./GateBgCard";
import { fullName } from "@/lib/names";
import { gateBgMeta } from "@/lib/gate-bg";

export default async function SettingsPage() {
  const me = await requirePermission("admin.settings");
  const [s, publicUrl, people, gateBg] = await Promise.all([
    prisma.appSettings.findUnique({ where: { id: "default" } }),
    readPublicUrl(),
    prisma.user.findMany({
      where: { deletedAt: null, status: "active" },
      select: { id: true, login: true, lastName: true, firstName: true, middleName: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    gateBgMeta(),
  ]);
  return (
    <div>
      <PageHeader title="Настройки системы" />
      <GateBgCard
        initial={{
          name: gateBg?.name || "",
          mime: gateBg?.mime || "",
          kind: gateBg?.kind || "",
          v: gateBg?.v || 0,
        }}
      />
      <PublicUrlBlock initialReady={Boolean(publicUrl)} canReveal={me.roleCode === "superadmin"} />
      <OfficeNetCard />
      <OfficeLanCard people={people.map((p) => ({ id: p.id, name: fullName(p) }))} />
      <ChatKeyCard />
      <TestDelivery
        people={people.map((p) => ({
          id: p.id,
          label: fullName(p),
          hint: p.login,
        }))}
      />
      <SettingsForm
        settings={{
          maxUploadMb: s?.maxUploadMb ?? 32,
          envMaxUploadMb: Number(process.env.CRM_MAX_UPLOAD_MB || 0) || 0,
          sessionDays: s?.sessionDays ?? 30,
          fnsEnabled: s?.fnsEnabled ?? false,
          fnsLogin: s?.fnsLogin || "",
          hasFnsPassword: Boolean(s?.fnsPassword),
          smtpHost: s?.smtpHost || "",
          smtpPort: s?.smtpPort || 587,
          smtpUser: s?.smtpUser || "",
          hasSmtpPassword: Boolean(s?.smtpPassword),
          smtpFrom: s?.smtpFrom || "",
          mailAutoSend: s?.mailAutoSend ?? true,
          accountantEmail: s?.accountantEmail || "vidial_kiv@mail.ru",
          imapHost: s?.imapHost || "",
          imapPort: s?.imapPort || 993,
          imapUser: s?.imapUser || "",
          hasImapPassword: Boolean(s?.imapPassword),
          imapFolder: s?.imapFolder || "INBOX",
        }}
      />
    </div>
  );
}
