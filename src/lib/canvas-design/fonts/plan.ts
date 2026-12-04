export type DupRow = { id: string; deletedAt: Date | string | null };

export function planDuplicate(rows: DupRow[]): { action: "create" } | { action: "reuse" | "restore"; id: string } {
  const active = rows.find((r) => !r.deletedAt);
  if (active) return { action: "reuse", id: active.id };
  const tomb = rows.find((r) => r.deletedAt);
  if (tomb) return { action: "restore", id: tomb.id };
  return { action: "create" };
}
