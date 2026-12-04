import { ageYears, officeYmd } from "./dates";

/** Birthday greetings live in greetings.ts (09:00 Omsk window, email + notify, suspension filter). */
export async function tickBirthdays() {
  const { tickBirthdayGreetings } = await import("./greetings");
  await tickBirthdayGreetings();
}

export function upcomingBirthdays<
  T extends {
    id: string;
    birthDate: Date | null;
    lastName: string;
    firstName: string;
    department?: { name: string } | null;
  },
>(people: T[], days = 14) {
  const today = officeYmd();
  const [y, m, d] = today.split("-").map(Number);
  const start = Date.UTC(y, m - 1, d);
  const out: { person: T; when: Date; inDays: number; age: number }[] = [];
  for (const p of people) {
    if (!p.birthDate) continue;
    const bm = p.birthDate.getUTCMonth();
    const bd = p.birthDate.getUTCDate();
    let when = Date.UTC(y, bm, bd);
    if (when < start) when = Date.UTC(y + 1, bm, bd);
    const inDays = Math.round((when - start) / 86400000);
    if (inDays > days) continue;
    const onYmd = new Date(when).toISOString().slice(0, 10);
    out.push({ person: p, when: new Date(when), inDays, age: ageYears(p.birthDate, onYmd) });
  }
  return out.sort((a, b) => a.inDays - b.inDays || a.person.lastName.localeCompare(b.person.lastName, "ru"));
}
