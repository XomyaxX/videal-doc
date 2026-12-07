import { fullName } from "@/lib/names";

export type MatchPerson = { id: string; lastName: string; firstName: string; middleName?: string | null };

export type NameMatch =
  | { status: "matched"; userId: string; suggestions: NameSuggestion[] }
  | { status: "ambiguous" | "unmatched"; userId?: undefined; suggestions: NameSuggestion[] };

export type NameSuggestion = { userId: string; name: string; distance: number };

function norm(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9\s-]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

function initialsOf(person: MatchPerson): string {
  const fi = norm(person.firstName || "").slice(0, 1);
  const mi = norm(person.middleName || "").slice(0, 1);
  return `${fi}${mi}`;
}

/**
 * Фамилия и инициалы совпали — это тот человек.
 * Фамилия отличается хотя бы на букву — только подсказка, без автозамены.
 */
export function matchEmployeeName(raw: string, people: MatchPerson[]): NameMatch {
  const n = norm(raw);
  const bits = n.split(" ").filter(Boolean);
  const last = bits[0] || "";
  const initials = bits.slice(1).join("").replace(/[^a-zа-я0-9]/gi, "");

  const exact = people.filter((p) => {
    const full = norm(fullName(p));
    const short = norm(`${p.lastName} ${initialsOf(p)}`);
    return full === n || short === n;
  });
  if (exact.length === 1) return { status: "matched", userId: exact[0].id, suggestions: [] };

  const byLast = people.filter((p) => norm(p.lastName) === last);
  const byInitials = byLast.filter((p) => {
    const have = initialsOf(p);
    if (!initials) return false;
    return have === initials || (initials.length === 1 && have.startsWith(initials));
  });
  if (byInitials.length === 1) return { status: "matched", userId: byInitials[0].id, suggestions: [] };
  if (byInitials.length > 1) {
    return { status: "ambiguous", suggestions: byInitials.map((p) => ({ userId: p.id, name: fullName(p), distance: 0 })) };
  }

  const suggestions = people
    .map((p) => ({ userId: p.id, name: fullName(p), distance: levenshtein(norm(p.lastName), last) }))
    .filter((s) => s.distance > 0 && s.distance <= 2)
    .sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name, "ru"))
    .slice(0, 5);
  return { status: "unmatched", suggestions };
}
