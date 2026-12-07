import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { getVacation, VacationError } from "@/lib/vacation/service";
import { VacationEditor } from "../VacationEditor";

export default async function VacationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const view = await getVacation(user, id).catch((e: unknown) => {
    if (e instanceof VacationError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  });
  return (
    <div>
      <PageHeader title={view.title} subtitle="Полоску можно перетащить, растянуть и разрезать. Если день нельзя выбрать, она вернётся на место и откроется окно с причиной." />
      <VacationEditor initial={view} />
    </div>
  );
}
