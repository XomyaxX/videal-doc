export function isLeaderPosition(name: string | null | undefined) {
  const n = (name || "").toLocaleLowerCase("ru");
  return n.includes("руководител") || n.includes("директор");
}

export function isLeaderRole(code: string | null | undefined, name?: string | null) {
  if (code === "sublead") return false;
  const roleName = (name || "").toLocaleLowerCase("ru");
  return code === "manager" || roleName === "руководитель";
}

export function isFundApprover(person: {
  position?: { name: string } | null;
  role?: { code: string; name?: string } | null;
}) {
  if (person.role?.code === "sublead") return false;
  return isLeaderPosition(person.position?.name) || isLeaderRole(person.role?.code, person.role?.name);
}

export function isHrAddressee(person: {
  position?: { name: string } | null;
  role?: { code: string; name?: string } | null;
}) {
  if (person.role?.code === "sublead") return false;
  const pos = (person.position?.name || "").toLocaleLowerCase("ru");
  const role = person.role?.code || "";
  if (isFundApprover(person)) return true;
  if (role === "admin" || role === "manager") return true;
  return pos.includes("директор") || pos.includes("художественн") || pos.includes("руководител");
}

/** Должность «Генеральный директор», не исполнительный и не просто «директор». */
export function isGeneralDirector(person: { position?: { name: string } | null }) {
  const n = (person.position?.name || "").toLocaleLowerCase("ru");
  return n.includes("генеральн") && n.includes("директор");
}
