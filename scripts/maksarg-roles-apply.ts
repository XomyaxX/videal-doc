/**
 * Наполнение и переключение настроек плана по ролям Максарга из JSON. По умолчанию dry-run: только печатает изменения.
 *   DATABASE_URL=file:/путь/videal.db npx tsx scripts/maksarg-roles-apply.ts --config owner-answers.json            # dry-run
 *   I_HAVE_OWNER_YES=да DATABASE_URL=... npx tsx scripts/maksarg-roles-apply.ts --config owner-answers.json --apply
 * Конфиг: { "dept": "maksarg", "settings": {directorMode, directorPool, directorFactEnabled, nameMap, links}, "bootstrap": {...} }
 * links (режим assigned): [{ "director": {login|userId}, "prompts": ["alexander", {"login": "..."}], "startsOn": "ГГГГ-ММ-ДД" }] —
 *   какие ПР закреплены за режиссёром с даты; ПР задаётся ключом слота (alexander/mikhail/kirill/denis) или человеком.
 * В nameMap человек задаётся userId или login; логин ищется среди активных, неоднозначный или не найденный — отказ (без угадывания).
 * Секреты не печатает.
 */
import { readFileSync } from "node:fs";
import { prisma } from "../src/lib/prisma";
import { officeYmd } from "../src/lib/dates";
import { ROLE_NAME_SLOTS, isPipeRole, type PipeRole } from "../src/lib/pipe-roles";
import { bootstrapRoles, saveDirectorLinks, saveRoleSettings, type BootstrapPerson } from "../src/lib/pipe-roles-settings";

const ACTOR = "system:maksarg-roles-apply";

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function resolveUser(ref: { userId?: string; login?: string; expectFullName?: string; expectActive?: boolean }, label: string): Promise<string> {
  let id: string;
  if (ref.userId) {
    const u = await prisma.user.findFirst({ where: { id: ref.userId, deletedAt: null, status: "active" }, select: { id: true } });
    if (!u) throw new Error(`${label}: нет активного пользователя с таким userId`);
    id = u.id;
  } else if (ref.login) {
    const rows = await prisma.user.findMany({ where: { login: ref.login, deletedAt: null, status: "active" }, select: { id: true } });
    if (rows.length !== 1) throw new Error(`${label}: логин ${rows.length === 0 ? "не найден среди активных" : "неоднозначен"}`);
    id = rows[0].id;
  } else {
    throw new Error(`${label}: укажите userId или login`);
  }
  if (ref.expectFullName != null || ref.expectActive != null) {
    const u = await prisma.user.findFirst({ where: { id }, select: { lastName: true, firstName: true, middleName: true, status: true, deletedAt: true } });
    if (!u) throw new Error(`${label}: пользователь не найден при сверке`);
    const active = !u.deletedAt && u.status === "active";
    if (ref.expectActive === true && !active) throw new Error(`${label}: ожидали active, статус=${u.status}${u.deletedAt ? ", есть deletedAt" : ""}`);
    if (ref.expectFullName) {
      const fio = [u.lastName, u.firstName, u.middleName].filter(Boolean).join(" ");
      if (fio !== ref.expectFullName) throw new Error(`${label}: ФИО «${fio}» ≠ ожидаемое «${ref.expectFullName}»`);
    }
  }
  return id;
}

async function main() {
  const cfgPath = arg("--config");
  if (!cfgPath) throw new Error("Usage: --config <file.json> [--apply]");
  const apply = process.argv.includes("--apply");
  if (apply && process.env.I_HAVE_OWNER_YES !== "да") throw new Error("STOP: для --apply нужен I_HAVE_OWNER_YES=да");
  const cfg = JSON.parse(readFileSync(cfgPath, "utf8")) as {
    dept?: string;
    settings?: {
      directorMode?: string; directorPool?: string; directorFactEnabled?: boolean;
      nameMap?: Record<string, { userId?: string; login?: string; startsOn?: string; expectFullName?: string; expectActive?: boolean }>;
      links?: { director: { userId?: string; login?: string }; prompts: (string | { userId?: string; login?: string })[]; startsOn: string }[];
    };
    bootstrap?: {
      effectiveFrom: string;
      promptMinutesPerMonth?: number;
      conceptPerWorkday?: number;
      people?: { role: string; userId?: string; login?: string; startsOn?: string }[];
      stubs?: { key: string; name: string; startsOn?: string }[];
    };
  };
  const dept = cfg.dept || "maksarg";
  const today = officeYmd();
  console.log(`maksarg-roles-apply MODE=${apply ? "apply" : "dry-run"} dept=${dept} db=${(process.env.DATABASE_URL || "").replace(/^file:/, "")}`);

  if (cfg.bootstrap) {
    const b = cfg.bootstrap;
    const people: BootstrapPerson[] = [];
    for (const p of b.people || []) {
      if (!isPipeRole(p.role)) throw new Error(`bootstrap: неизвестная роль ${p.role}`);
      people.push({ role: p.role as PipeRole, userId: await resolveUser(p, `bootstrap ${p.role}`), startsOn: p.startsOn || b.effectiveFrom });
    }
    const r = await bootstrapRoles({
      dept,
      actorId: ACTOR,
      effectiveFrom: b.effectiveFrom,
      promptMinutesPerMonth: b.promptMinutesPerMonth ?? 20,
      conceptPerWorkday: b.conceptPerWorkday ?? 17,
      people,
      stubs: b.stubs || [],
      dryRun: !apply,
    });
    if (!r.ok) throw new Error(r.error);
    console.log(`bootstrap: ${r.changes.length ? "" : "ничего менять не нужно"}`);
    for (const c of r.changes) console.log("  •", c);
  }

  if (cfg.settings) {
    const s = cfg.settings;
    const input: Record<string, unknown> = {};
    if (s.directorMode !== undefined) input.directorMode = s.directorMode;
    if (s.directorPool !== undefined) input.directorPool = s.directorPool;
    if (s.directorFactEnabled !== undefined) input.directorFactEnabled = s.directorFactEnabled;
    if (s.nameMap !== undefined) {
      const map: Record<string, { userId: string; startsOn?: string }> = {};
      for (const [key, ref] of Object.entries(s.nameMap)) {
        if (!ROLE_NAME_SLOTS.some((x) => x.key === key)) throw new Error(`nameMap: неизвестный слот ${key} (${ROLE_NAME_SLOTS.map((x) => x.key).join(", ")})`);
        if (!ref || (!ref.userId && !ref.login)) continue; // пусто = не назначено
        map[key] = { userId: await resolveUser(ref, `слот ${key}`), ...(ref.startsOn ? { startsOn: ref.startsOn } : {}) };
      }
      input.nameMap = map;
    }
    const r = await saveRoleSettings({ dept, actorId: ACTOR, today, input, dryRun: !apply });
    if (!r.ok) throw new Error(r.error);
    console.log(`settings: ${r.changes.length ? "" : "без изменений"}`);
    for (const c of r.changes) console.log("  •", c);
    if (apply) {
      await prisma.auditLog.create({ data: { userId: null, action: "piperole.settings.script", entity: "PipeRoleSettings", entityId: dept, details: JSON.stringify({ dept, was: r.was, became: r.became }).slice(0, 2000) } });
    }
  }
  for (const [i, l] of (cfg.settings?.links || []).entries()) {
    if (!l || !l.startsOn) throw new Error(`links[${i}]: укажите startsOn`);
    const dirUser = await resolveUser(l.director || {}, `links[${i}] режиссёр`);
    const dirRow = await prisma.pipeRoleAssign.findFirst({ where: { dept, role: "director", userId: dirUser, OR: [{ endsOn: null }, { endsOn: { gte: l.startsOn } }] }, orderBy: { startsOn: "desc" } });
    if (!dirRow) throw new Error(`links[${i}]: этот человек не назначен режиссёром в плане отдела`);
    const ids: string[] = [];
    for (const ref of l.prompts || []) {
      if (typeof ref === "string") {
        if (!ROLE_NAME_SLOTS.some((x) => x.key === ref)) throw new Error(`links[${i}]: неизвестный слот ${ref}`);
        const row = await prisma.pipeRoleAssign.findFirst({ where: { dept, role: "prompt_director", stubKey: ref, endsOn: null } });
        if (!row) throw new Error(`links[${i}]: нет открытой строки слота ${ref} (сначала bootstrap)`);
        ids.push(row.id);
      } else {
        const uid = await resolveUser(ref, `links[${i}] ПР`);
        const rows = await prisma.pipeRoleAssign.findMany({ where: { dept, role: "prompt_director", userId: uid, endsOn: null } });
        if (rows.length !== 1) throw new Error(`links[${i}]: ПР ${rows.length ? "в нескольких строках — укажите слот" : "не назначен в плане отдела"}`);
        ids.push(rows[0].id);
      }
    }
    const r = await saveDirectorLinks({ dept, actorId: ACTOR, directorAssignId: dirRow.id, promptAssignIds: ids, startsOn: l.startsOn, dryRun: !apply });
    if (!r.ok) throw new Error(`links[${i}]: ${r.error}`);
    console.log(`links[${i}]: ${r.changes.length ? "" : "без изменений"}`);
    for (const c of r.changes) console.log("  •", c);
    if (apply && r.changes.length) {
      await prisma.auditLog.create({ data: { userId: null, action: "piperole.links.script", entity: "PipeRoleLink", entityId: dirRow.id, details: JSON.stringify({ dept, startsOn: l.startsOn, changes: r.changes }).slice(0, 2000) } });
    }
  }
  console.log(apply ? "APPLIED" : "DRY-RUN: ничего не записано");
}

main()
  .catch((e) => {
    console.error(String(e?.message || e));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
