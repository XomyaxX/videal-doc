import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { dayplanUrl } from "@/lib/dayplan-only";
import { ProdNav } from "@/components/ProdNav";
import { canSeeScores } from "@/lib/prod-server";
import { canLeadProd } from "@/lib/prod";

export default async function ProdLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePermission("prod.view");
  if (user.dayplanOnly) {
    // Флаг prod.dayplan_only: без вкладок «Производства»; всё, кроме /prod/pipeline, — на «План дня» (основной фильтр — middleware).
    const path = (await headers()).get("x-vd-path") || "";
    if (path !== "/prod/pipeline") redirect(dayplanUrl(user.dayplanOnly));
    return <div data-dayplan-only="1">{children}</div>;
  }
  return (
    <div>
      <ProdNav showScores={canSeeScores(user)} canCreate={canLeadProd(user)} />
      {children}
    </div>
  );
}
