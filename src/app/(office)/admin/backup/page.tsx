import { requirePermission } from "@/lib/auth";
import { PageHeader, Card } from "@/components/ui";
import { nasBackupView } from "@/lib/nas-backup-status";
import { BackupPanel } from "./BackupPanel";
import { NasBackupTile } from "./NasBackupTile";

export const dynamic = "force-dynamic";

export default async function BackupPage() {
  await requirePermission("admin.backup");
  const nas = await nasBackupView();
  return (
    <div>
      <PageHeader
        title="Резервные копии"
        subtitle="Снимки базы — на этом сервере; каждую ночь сервер копируется на NAS."
      />
      <NasBackupTile v={nas} />
      <Card className="mb-6 max-w-lg space-y-1 text-sm">
        <h2 className="font-serif text-xl text-navy">Как устроены копии</h2>
        <p>• База и снимки: список ниже хранится на сервере; ночные снимки также уходят на NAS как часть дерева videal-edo.</p>
        <p>• Общая папка (share) — каждую ночь около 03:15 копируется на NAS 192.168.1.36 (Ubuntu), с версиями.</p>
        <p>• /srv/videal-edo — тоже на NAS: код, data/files, backups, снимок базы (без node_modules, .next и временных файлов базы).</p>
        <p>• Уведомления на почту: начало, успех, ошибка, частичный успех.</p>
      </Card>
      <BackupPanel />
    </div>
  );
}
