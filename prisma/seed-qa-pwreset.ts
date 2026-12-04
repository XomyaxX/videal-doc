import { readFileSync } from "fs";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/password";
import { ROLE_PRESETS } from "../src/lib/permissions";
import { ORG_REQUISITES } from "../src/lib/org";

type QaAccount = {
  email: string;
  role: string;
  status: string;
  mustChangePassword: boolean;
  password: string;
  note?: string;
};

const prisma = new PrismaClient();

async function main() {
  const seedPath = process.env.QA_SEED_JSON;
  if (!seedPath) {
    throw new Error("QA_SEED_JSON is required (path to synthetic qa.* accounts, not committed)");
  }
  const accounts = JSON.parse(readFileSync(seedPath, "utf8")) as Record<string, QaAccount>;

  await prisma.appSettings.upsert({
    where: { id: "default" },
    create: { id: "default", mailAutoSend: true, sessionDays: 30 },
    update: { mailAutoSend: true },
  });

  const org = await prisma.organization.findFirst();
  if (!org) {
    await prisma.organization.create({
      data: {
        ...ORG_REQUISITES,
        directorTitle: "Генеральный директор",
        directorName: "Тестовый Стенд",
      },
    });
  }

  const roleIds: Record<string, string> = {};
  const roles = [
    { code: "superadmin", name: "Суперадмин", description: "Полный доступ" },
    { code: "admin", name: "Администратор", description: "Сотрудники, документы, настройки" },
    { code: "employee", name: "Сотрудник", description: "Ознакомление и свои документы" },
  ];
  for (const r of roles) {
    const preset = ROLE_PRESETS[r.code] ?? [];
    const row = await prisma.role.upsert({
      where: { code: r.code },
      create: {
        code: r.code,
        name: r.name,
        description: r.description,
        isSystem: true,
        permissions: JSON.stringify(preset),
      },
      update: { name: r.name, description: r.description, permissions: JSON.stringify(preset) },
    });
    roleIds[r.code] = row.id;
  }

  const dept =
    (await prisma.department.findFirst({ where: { name: "Тестовый отдел", deletedAt: null } })) ??
    (await prisma.department.create({ data: { name: "Тестовый отдел" } }));

  for (const [login, acc] of Object.entries(accounts)) {
    if (!login.startsWith("qa.")) {
      throw new Error(`Refusing to seed non-qa login: ${login}`);
    }
    const roleId = roleIds[acc.role];
    if (!roleId) throw new Error(`Unknown role ${acc.role} for ${login}`);
    const lastName = login.replace("qa.", "Qa");
    const data = {
      login,
      passwordHash: hashPassword(acc.password),
      lastName,
      firstName: "Стенд",
      middleName: "",
      email: acc.email,
      phone: "",
      roleId,
      departmentId: dept.id,
      status: acc.status,
      mustChangePassword: acc.mustChangePassword,
      deletedAt: acc.status === "dismissed" ? new Date() : null,
    };
    await prisma.user.upsert({
      where: { login },
      create: data,
      update: data,
    });
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
