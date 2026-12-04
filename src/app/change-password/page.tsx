import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { safeNext } from "@/lib/origin";
import { ChangePasswordForm } from "./ChangePasswordForm";

export default async function ChangePasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login?next=/change-password");
  const { next: nextRaw } = await searchParams;
  const nextPath = session.user.mustChangePassword ? safeNext(nextRaw) || "/" : safeNext(nextRaw) || "/profile";
  return <ChangePasswordForm mustChange={session.user.mustChangePassword} nextPath={nextPath} />;
}
