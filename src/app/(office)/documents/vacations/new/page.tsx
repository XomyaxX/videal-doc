import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { canManageVacations } from "@/lib/vacation/access";
import { listCandidates } from "@/lib/vacation/service";
import { NewVacationForm } from "./NewVacationForm";

export default async function NewVacationPage() {
  const user = await requireUser();
  if (!canManageVacations(user)) redirect("/forbidden");
  const year = 2027;
  const people = await listCandidates(year);
  return (
    <div>
      <PageHeader title="График отпусков на год" subtitle="Состав, лимит, закрытые периоды и дедлайн. Отпуска сотрудники поставят сами, система может предложить черновик." />
      <NewVacationForm initialYear={year} people={people} />
    </div>
  );
}
