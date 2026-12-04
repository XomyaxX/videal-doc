#!/usr/bin/env node
/** Send NAS backup status mail via studio SMTP from AppSettings. No Next.js. */
import { createDecipheriv, createHash } from "crypto";
import { readFileSync, existsSync } from "fs";
import { spawnSync } from "child_process";
import { createRequire } from "module";

const PREFIX = "enc:v1:";
const APP = process.env.VIDEAL_EDO_ROOT || "/srv/videal-edo";
const ENV_FILE = process.env.VIDEAL_EDO_ENV || `${APP}/.env`;
const DB = process.env.VIDEAL_EDO_DB || `${APP}/data/videal.db`;

function die(msg) {
  console.error(msg);
  process.exit(1);
}

function parseArgs(argv) {
  const out = { to: "", subject: "", body: "", bodyFile: "", dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i] || "";
    if (a === "--to") out.to = next();
    else if (a === "--subject") out.subject = next();
    else if (a === "--body-file") out.bodyFile = next();
    else if (a === "--body") out.body = next();
    else if (a === "--dry-run" || a === "--print-recipients") out.dryRun = true;
  }
  return out;
}

function splitAddresses(raw) {
  return [...new Set(
    String(raw || "")
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter((s) => s.includes("@")),
  )];
}

function confNotify() {
  const path = process.env.NAS_BACKUP_CONF || "/etc/nas-backup.conf";
  if (!existsSync(path)) return "";
  try {
    const line = readFileSync(path, "utf8")
      .split(/\r?\n/)
      .find((l) => l.startsWith("NOTIFY_EMAIL="));
    if (!line) return "";
    let v = line.slice("NOTIFY_EMAIL=".length).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    return v;
  } catch {
    return "";
  }
}

function loadEnv(path) {
  const out = {};
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 0) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

function keysFromEnv(env) {
  const out = [];
  for (const raw of [env.SESSION_SECRET || "", env.SESSION_SECRET_PREV || ""]) {
    if (raw.length >= 16) out.push(createHash("sha256").update(raw).digest());
  }
  return out;
}

function revealSecret(stored, keyList) {
  const raw = stored || "";
  if (!raw.startsWith(PREFIX)) return raw;
  if (!keyList.length) return "";
  const parts = raw.slice(PREFIX.length).split(".");
  if (parts.length !== 3) return "";
  const [iv, tag, enc] = parts.map((p) => Buffer.from(p, "base64url"));
  for (const k of keyList) {
    try {
      const d = createDecipheriv("aes-256-gcm", k, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
    } catch {
      /* previous key */
    }
  }
  return "";
}

function sqliteJson(sql) {
  const r = spawnSync("sqlite3", ["-json", DB, sql], { encoding: "utf8" });
  if (r.status !== 0) die(`sqlite3: ${(r.stderr || r.stdout || "fail").trim()}`);
  return JSON.parse(r.stdout || "[]");
}

/**
 * Отсечка Людмилы (зеркало MAIL_MUTE_* из src/lib/mail.ts) — на случай, если её адрес
 * когда-нибудь попадёт в NOTIFY_EMAIL.
 */
const MUTE_USER_IDS = ["cmtcvx67o000212mfy0mscbpc"];
const MUTE_EMAILS = ["l.zalutskaya@list.ru"];

function sqlQuote(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

/**
 * Адреса уволенных/удалённых (status='dismissed' OR deletedAt IS NOT NULL) из videal.db,
 * только чтение (URI mode=ro, без блокировок записи). Адрес, который есть у активного
 * неудалённого сотрудника, НЕ блокируется (пример: удалённый дубль «администратор» и
 * активный Гирсов с одним girsovva@…). Возвращает null при ошибке — fail-open.
 */
function blockedRecipients() {
  const sql = `
    SELECT DISTINCT lower(trim(email)) AS e FROM User
     WHERE trim(email) != '' AND (status = 'dismissed' OR deletedAt IS NOT NULL)
       AND lower(trim(email)) NOT IN (
         SELECT lower(trim(email)) FROM User
          WHERE trim(email) != '' AND status != 'dismissed' AND deletedAt IS NULL)
    UNION
    SELECT lower(trim(email)) FROM User
     WHERE trim(email) != '' AND id IN (${MUTE_USER_IDS.map(sqlQuote).join(",")});`;
  const r = spawnSync(
    "sqlite3",
    ["-readonly", "-json", "-cmd", ".timeout 3000", `file:${DB}?mode=ro`, sql],
    { encoding: "utf8", timeout: 15000 },
  );
  if (r.error || r.status !== 0) {
    console.error(
      `WARN dismissed-filter: videal.db недоступна (${(r.error && r.error.message) || (r.stderr || "").trim() || "rc=" + r.status}); письмо уходит без фильтра`,
    );
    return null;
  }
  try {
    const rows = JSON.parse(r.stdout || "[]");
    const out = new Set(rows.map((x) => String(x.e || "").trim()).filter(Boolean));
    for (const e of MUTE_EMAILS) out.add(e.toLowerCase());
    return out;
  } catch (e) {
    console.error(`WARN dismissed-filter: не разобран ответ sqlite3 (${e instanceof Error ? e.message : e}); письмо уходит без фильтра`);
    return null;
  }
}

function maskEmail(e) {
  const [u, d] = String(e).split("@");
  return `${(u || "").slice(0, 3)}***@${d || ""}`;
}

function filterRecipients(list) {
  const blocked = blockedRecipients();
  if (!blocked) return list;
  const kept = [];
  const dropped = [];
  for (const rcpt of list) {
    if (blocked.has(rcpt.toLowerCase())) dropped.push(rcpt);
    else kept.push(rcpt);
  }
  if (dropped.length) {
    console.log(`dismissed-filter: исключено ${dropped.length} (уволен/удалён/mute): ${dropped.map(maskEmail).join(", ")}`);
  }
  return kept;
}

function domainSmtp(email) {
  const domain = String(email.split("@")[1] || "").toLowerCase();
  if (["mail.ru", "bk.ru", "list.ru", "inbox.ru", "internet.ru"].includes(domain)) {
    return { host: "smtp.mail.ru", port: 465 };
  }
  if (["yandex.ru", "yandex.com", "ya.ru"].includes(domain)) {
    return { host: "smtp.yandex.ru", port: 465 };
  }
  if (["gmail.com", "googlemail.com"].includes(domain)) {
    return { host: "smtp.gmail.com", port: 587 };
  }
  return null;
}

function accounts(env) {
  const keyList = keysFromEnv(env);
  const out = [];
  const seen = new Set();
  const add = (host, port, user, password, from, label) => {
    const u = String(user || "").trim();
    const p = revealSecret(String(password || ""), keyList);
    const f = String(from || u).trim();
    const h = String(host || "").trim();
    if (!h || !u || !p || !f) return;
    const id = `${h}|${u}|${f}`;
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ host: h, port: Number(port) || 465, user: u, password: p, from: f, label });
  };

  const settings = sqliteJson(
    "SELECT smtpHost, smtpPort, smtpUser, smtpPassword, smtpFrom FROM AppSettings WHERE id='default';",
  )[0];
  const fallbackHost = settings ? String(settings.smtpHost || "").trim() : "";
  const fallbackPort = settings ? Number(settings.smtpPort) || 465 : 465;
  const users = sqliteJson(
    "SELECT email, smtpPassword FROM User WHERE deletedAt IS NULL AND smtpPassword != '' AND email != '';",
  );
  for (const u of users) {
    const preset = domainSmtp(u.email) || (fallbackHost ? { host: fallbackHost, port: fallbackPort } : null);
    if (!preset) continue;
    add(preset.host, preset.port, u.email, u.smtpPassword, u.email, u.email);
  }
  if (settings) {
    add(
      settings.smtpHost,
      settings.smtpPort,
      settings.smtpUser,
      settings.smtpPassword,
      settings.smtpFrom || settings.smtpUser,
      "studio",
    );
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const rawList = splitAddresses(`${args.to || ""},${process.env.NOTIFY_EMAIL || ""},${confNotify()}`);
  const toList = filterRecipients(rawList);
  if (args.dryRun) {
    console.log(`dry-run: исходный список: ${rawList.join(", ") || "(пусто)"}`);
    console.log(`dry-run: ушло бы на: ${toList.join(", ") || "(никому)"}`);
    process.exit(0);
  }
  if (rawList.length && !toList.length) {
    console.log("dismissed-filter: все получатели исключены, письмо не отправляется");
    process.exit(0);
  }
  const subject = (args.subject || "").trim();
  let body = args.body || "";
  if (args.bodyFile) body = readFileSync(args.bodyFile, "utf8");
  if (!body) body = readFileSync(0, "utf8");
  if (!toList.length) die("need --to");
  if (!subject) die("need --subject");
  if (!body.trim()) die("empty body");

  const env = loadEnv(ENV_FILE);
  const list = accounts(env);
  if (!list.length) die("SMTP not configured in AppSettings or user profiles");

  const require = createRequire(`${APP}/package.json`);
  const nodemailer = require("nodemailer");
  const sent = [];
  const failed = [];
  for (const rcpt of toList) {
    const errors = [];
    let ok = false;
    for (const acc of list) {
      try {
        const transport = nodemailer.createTransport({
          host: acc.host,
          port: acc.port,
          secure: acc.port === 465,
          auth: { user: acc.user, pass: acc.password },
        });
        await transport.sendMail({ from: acc.from, to: rcpt, subject, text: body });
        console.log(`sent to ${rcpt} via ${acc.label}`);
        sent.push(rcpt);
        ok = true;
        break;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        errors.push(`${acc.label}: ${msg}`);
      }
    }
    if (!ok) failed.push(`${rcpt}: ${errors.join(" | ")}`);
  }
  if (failed.length) console.error(failed.join(" || "));
  if (!sent.length) die(failed.join(" || ") || "send failed");
}

main().catch((e) => die(e instanceof Error ? e.message : String(e)));
