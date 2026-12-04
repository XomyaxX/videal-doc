import { createHash, randomUUID } from "crypto";
import { createReadStream, createWriteStream } from "fs";
import { mkdir, open, readdir, readFile, rm, stat, writeFile } from "fs/promises";
import path from "path";
import { pipeline } from "stream/promises";
import { Transform } from "stream";
import { sniffMedia } from "@videal-doc/canvas-assets/core";
import { prisma } from "./prisma";
import { userCan, type SessionUser } from "./types";
import { canViewArchive } from "./archive-access";
import { canLeadProd, canManageProd } from "./prod";
import { canSeeMeeting } from "./meet";

const ALLOWED: Record<string, string[]> = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "application/msword": [".doc"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
  "application/vnd.ms-excel": [".xls"],
  "model/gltf-binary": [".glb"],
  "model/gltf+json": [".gltf"],
  "application/x-blender": [".blend"],
  "model/fbx": [".fbx"],
  "model/obj": [".obj"],
  "model/stl": [".stl"],
  "model/vnd.collada+xml": [".dae"],
};

function looksPdf(b: Buffer) {
  const head = b.subarray(0, 2048).toString("latin1");
  return head.includes("%PDF-");
}

const MAGIC: { mime: string; test: (b: Buffer) => boolean }[] = [
  { mime: "application/pdf", test: looksPdf },
  { mime: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", test: (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/webp", test: (b) => b.slice(0, 4).toString() === "RIFF" && b.slice(8, 12).toString() === "WEBP" },
  // GIF распознаётся всегда, но в общий ALLOWED не входит: принимается только там, где вызывающий передал extraMimes (холст).
  { mime: "image/gif", test: (b) => b.length >= 6 && ["GIF87a", "GIF89a"].includes(b.subarray(0, 6).toString("latin1")) },
  // Холст 2.1b: HEIC-оригинал, видео, санитизированный SVG — распознаются всегда, принимаются только с extraMimes (холст).
  { mime: "image/heic", test: (b) => sniffMedia(b).mime === "image/heic" || sniffMedia(b).mime === "image/heif" },
  { mime: "video/mp4", test: (b) => sniffMedia(b).mime === "video/mp4" },
  { mime: "video/webm", test: (b) => sniffMedia(b).mime === "video/webm" },
  { mime: "video/quicktime", test: (b) => sniffMedia(b).mime === "video/quicktime" },
  { mime: "image/svg+xml", test: (b) => sniffMedia(b).mime === "image/svg+xml" },
  { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", test: (b) => b[0] === 0x50 && b[1] === 0x4b },
  { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", test: (b) => b[0] === 0x50 && b[1] === 0x4b },
];

export function fileRoot(): string {
  const root = process.env.FILE_ROOT || path.join(/* turbopackIgnore: true */ process.cwd(), "data", "files");
  return path.resolve(/* turbopackIgnore: true */ root);
}

export function safeFilePart(name: string) {
  return (
    (name || "file")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .replace(/\.\./g, "_")
      .replace(/^\.+/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || "file"
  );
}

export function assertInside(root: string, abs: string) {
  const r = path.resolve(/* turbopackIgnore: true */ root);
  const a = path.resolve(/* turbopackIgnore: true */ abs);
  const prefix = r.endsWith(path.sep) ? r : r + path.sep;
  if (a !== r && !a.startsWith(prefix)) throw new Error("Некорректный путь");
  return a;
}

export async function assemblePartFiles(dir: string, chunkTotal: number, maxBytes: number) {
  const dest = assertInside(dir, path.join(/* turbopackIgnore: true */ dir, "assembled.bin"));
  await rm(dest, { force: true }).catch(() => null);
  let total = 0;
  for (let i = 0; i < chunkTotal; i++) {
    const p = assertInside(dir, path.join(/* turbopackIgnore: true */ dir, `${String(i).padStart(5, "0")}.part`));
    const st = await stat(/* turbopackIgnore: true */ p);
    total += st.size;
    if (total > maxBytes) throw new Error("Файл слишком большой");
    await pipeline(createReadStream(/* turbopackIgnore: true */ p), createWriteStream(/* turbopackIgnore: true */ dest, { flags: "a" }));
  }
  return { path: dest, size: total };
}

export async function readFileHead(abs: string, bytes = 64 * 1024) {
  const fh = await open(/* turbopackIgnore: true */ abs, "r");
  try {
    const buf = Buffer.alloc(bytes);
    const { bytesRead } = await fh.read(buf, 0, bytes, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

export async function pruneTmpUploads(subdir: string, maxAgeMs = 24 * 60 * 60 * 1000) {
  const root = path.join(/* turbopackIgnore: true */ fileRoot(), subdir);
  try {
    const names = await readdir(/* turbopackIgnore: true */ root);
    const now = Date.now();
    for (const name of names) {
      const abs = assertInside(root, path.join(/* turbopackIgnore: true */ root, name));
      try {
        const st = await stat(/* turbopackIgnore: true */ abs);
        if (now - st.mtimeMs > maxAgeMs) await rm(/* turbopackIgnore: true */ abs, { recursive: true, force: true });
      } catch {
        /* skip */
      }
    }
  } catch {
    /* no tmp dir */
  }
}

export function sniffMime(buffer: Buffer, declared: string, filename: string, extraMimes?: Record<string, string[]>): string | null {
  const ext = path.extname(filename).toLowerCase();
  if (looksPdf(buffer) && (ext === ".pdf" || ext === "" || declared.includes("pdf"))) {
    return "application/pdf";
  }
  if (ext === ".glb") return "model/gltf-binary";
  if (ext === ".gltf") return "model/gltf+json";
  if (ext === ".blend") return "application/x-blender";
  if (ext === ".fbx") return "model/fbx";
  if (ext === ".obj") return "model/obj";
  if (ext === ".stl") return "model/stl";
  const magic = MAGIC.find((m) => m.test(buffer));
  const declaredNorm = declared.split(";")[0].trim().toLowerCase();
  const mime = magic?.mime || declaredNorm;
  const allowedExt = ALLOWED[mime] ?? extraMimes?.[mime];
  if (!allowedExt) return null;
  // доп. типы (extraMimes) — только по магическим байтам, без доверия заявленному MIME
  if (!ALLOWED[mime] && magic?.mime !== mime) return null;
  if (ext && !allowedExt.includes(ext)) {
    if (mime.startsWith("image/") && [".jpg", ".jpeg", ".png", ".webp"].includes(ext)) return mime;
    if (!magic) return null;
  }
  return mime;
}

export async function saveUpload(opts: {
  buffer: Buffer;
  originalName: string;
  declaredMime: string;
  userId: string;
  maxBytes: number;
  /** Доп. MIME → расширения сверх общего allowlist (только по магическим байтам). */
  extraMimes?: Record<string, string[]>;
}) {
  if (opts.buffer.length === 0) throw new Error("Пустой файл");
  if (opts.buffer.length > opts.maxBytes) throw new Error("Файл слишком большой");
  const mime = sniffMime(opts.buffer, opts.declaredMime, opts.originalName, opts.extraMimes);
  if (!mime) throw new Error("Этот тип файла нельзя загрузить");

  const id = randomUUID();
  const ext = path.extname(opts.originalName).toLowerCase() || "";
  const rel = `${id}${ext}`;
  const dir = fileRoot();
  await mkdir(dir, { recursive: true });
  const abs = path.join(/* turbopackIgnore: true */ dir, rel);
  await writeFile(/* turbopackIgnore: true */ abs, opts.buffer);

  const sha256 = createHash("sha256").update(opts.buffer).digest("hex");
  return prisma.storedFile.create({
    data: {
      id,
      originalName: path.basename(opts.originalName).slice(0, 200),
      mimeType: mime,
      size: opts.buffer.length,
      path: rel,
      sha256,
      createdById: opts.userId,
    },
  });
}

export async function saveUploadFromPath(opts: {
  srcPath: string;
  size: number;
  originalName: string;
  declaredMime: string;
  userId: string;
  maxBytes: number;
}) {
  if (opts.size === 0) throw new Error("Пустой файл");
  if (opts.size > opts.maxBytes) throw new Error("Файл слишком большой");
  const head = await readFileHead(opts.srcPath);
  const mime = sniffMime(head, opts.declaredMime, opts.originalName);
  if (!mime) throw new Error("Этот тип файла нельзя загрузить");

  const id = randomUUID();
  const ext = path.extname(opts.originalName).toLowerCase() || "";
  const rel = `${id}${ext}`;
  const dir = fileRoot();
  await mkdir(dir, { recursive: true });
  const abs = assertInside(dir, path.join(/* turbopackIgnore: true */ dir, rel));
  const hash = createHash("sha256");
  await pipeline(
    createReadStream(/* turbopackIgnore: true */ opts.srcPath),
    new Transform({
      transform(chunk, _enc, cb) {
        hash.update(chunk);
        cb(null, chunk);
      },
    }),
    createWriteStream(/* turbopackIgnore: true */ abs),
  );
  return prisma.storedFile.create({
    data: {
      id,
      originalName: path.basename(opts.originalName).slice(0, 200),
      mimeType: mime,
      size: opts.size,
      path: rel,
      sha256: hash.digest("hex"),
      createdById: opts.userId,
    },
  });
}

export async function readStoredFile(id: string) {
  const rec = await prisma.storedFile.findUnique({ where: { id } });
  if (!rec) return null;
  if (rec.path.includes("..") || path.isAbsolute(rec.path)) return null;
  const abs = assertInside(fileRoot(), path.join(/* turbopackIgnore: true */ fileRoot(), rec.path));
  const buffer = await readFile(/* turbopackIgnore: true */ abs);
  return { rec, buffer };
}

export async function canReadStoredFile(user: SessionUser, fileId: string): Promise<boolean> {
  if (user.roleCode === "superadmin" || user.roleCode === "admin") return true;
  const rec = await prisma.storedFile.findUnique({ where: { id: fileId }, select: { id: true, createdById: true } });
  if (!rec) return false;
  if (rec.createdById === user.id) return true;
  if (userCan(user, "users.manage")) {
    const guestNda = await prisma.guestNda.findFirst({ where: { fileId }, select: { id: true } });
    if (guestNda) return true;
  }

  const [doc, signed, receipt, hr, fund, purchase, purchaseExtra, purchaseReqFile, libItem, libFile, personDoc, photo, signature, org, jobFile, groupAvatar, revision] = await Promise.all([
    prisma.document.findFirst({
      where: { OR: [{ originalFileId: fileId }, { printFileId: fileId }] },
      select: { id: true, authorId: true },
    }),
    prisma.documentRecipient.findFirst({
      where: { signedFileId: fileId },
      select: { userId: true, document: { select: { authorId: true } } },
    }),
    prisma.receipt.findFirst({
      where: { OR: [{ sourceFileId: fileId }, { files: { some: { fileId } } }] },
      select: { report: { select: { userId: true } } },
    }),
    prisma.hrRequest.findFirst({
      where: { signedFileId: fileId },
      select: { authorId: true, managerId: true },
    }),
    prisma.fundRequestFile.findFirst({
      where: { fileId },
      select: { request: { select: { authorId: true, managerId: true } } },
    }),
    prisma.purchaseItem.findFirst({
      where: { fileId },
      select: { request: { select: { authorId: true } } },
    }),
    prisma.purchaseItemFile.findFirst({
      where: { fileId },
      select: { item: { select: { request: { select: { authorId: true } } } } },
    }),
    prisma.purchaseRequestFile.findFirst({
      where: { fileId },
      select: { request: { select: { authorId: true } } },
    }),
    prisma.libraryItem.findFirst({
      where: { deletedAt: null, OR: [{ fileId }, { previewFileId: fileId }] },
      select: { id: true },
    }),
    prisma.libraryFile.findFirst({
      where: { fileId, item: { deletedAt: null } },
      select: { itemId: true },
    }),
    prisma.personDocument.findFirst({
      where: { fileId },
      select: { userId: true, user: { select: { id: true, departmentId: true, managerId: true } } },
    }),
    prisma.user.findFirst({
      where: { photoFileId: fileId },
      select: { id: true },
    }),
    prisma.user.findFirst({
      where: { signatureFileId: fileId },
      select: { id: true },
    }),
    prisma.organization.findFirst({
      where: { OR: [{ logoFileId: fileId }, { facsimileFileId: fileId }] },
      select: { id: true },
    }),
    prisma.jobMessageFile.findFirst({
      where: { fileId, message: { deletedAt: null } },
      select: { message: { select: { jobId: true } } },
    }),
    prisma.chat.findFirst({
      where: { avatarFileId: fileId },
      select: { id: true },
    }),
    prisma.documentRevision.findFirst({
      where: { fileId },
      select: { document: { select: { id: true, authorId: true } } },
    }),
  ]);

  if (org) return true;
  if (photo) return true;
  if (groupAvatar) return true;
  if (signature) return signature.id === user.id || userCan(user, "users.view");
  if (libItem || libFile) {
    if (user.roleCode === "remote") return false;
    if (!(userCan(user, "prod.work") || userCan(user, "prod.lead") || userCan(user, "prod.manage"))) return false;
    const itemId = libItem?.id || libFile?.itemId;
    if (!itemId) return false;
    const { libraryItemVisible } = await import("./library");
    return libraryItemVisible(user, itemId);
  }
  if (personDoc) return canViewArchive(user, personDoc.user);

  const letter = doc || revision?.document;
  if (letter) {
    if (userCan(user, "docs.view_all") || letter.authorId === user.id) return true;
    const mine = await prisma.documentRecipient.findFirst({
      where: { documentId: letter.id, userId: user.id },
      select: { id: true },
    });
    if (mine) return true;
  }
  if (signed) {
    if (signed.userId === user.id || signed.document.authorId === user.id || userCan(user, "docs.view_all")) return true;
  }
  if (receipt) {
    if (receipt.report.userId === user.id || userCan(user, "finance.view_all")) return true;
  }
  if (hr) {
    if (hr.authorId === user.id || hr.managerId === user.id) return true;
  }
  if (fund) {
    if (
      fund.request.authorId === user.id ||
      fund.request.managerId === user.id ||
      userCan(user, "finance.view_all") ||
      userCan(user, "finance.approve")
    ) {
      return true;
    }
  }
  const purchaseAuthor =
    purchase?.request.authorId ||
    purchaseExtra?.item.request.authorId ||
    purchaseReqFile?.request.authorId;
  if (purchaseAuthor) {
    if (purchaseAuthor === user.id || userCan(user, "requests.aho")) return true;
  }
  if (jobFile) {
    if (canLeadProd(user) || canManageProd(user)) return true;
    const jobId = jobFile.message.jobId;
    const [member, assigned] = await Promise.all([
      prisma.jobMember.findUnique({ where: { jobId_userId: { jobId, userId: user.id } } }),
      prisma.task.findFirst({
        where: { jobId, deletedAt: null, OR: [{ assigneeId: user.id }, { helperId: user.id }] },
        select: { id: true },
      }),
    ]);
    if (member || assigned) return true;
  }
  const meetByFile = await prisma.meeting.findFirst({
    where: {
      deletedAt: null,
      OR: [
        { recordingFileId: fileId },
        { files: { some: { OR: [{ fileId }, { previewFileId: fileId }] } } },
      ],
    },
    select: {
      authorId: true,
      visibility: true,
      participants: { select: { userId: true } },
      viewers: { select: { userId: true } },
    },
  });
  if (meetByFile && canSeeMeeting(user, meetByFile)) return true;
  const libPrev = await prisma.libraryFile.findFirst({
    where: { previewFileId: fileId, item: { deletedAt: null } },
    select: { itemId: true },
  });
  if (libPrev && (userCan(user, "prod.work") || userCan(user, "prod.lead") || userCan(user, "prod.manage"))) {
    const { libraryItemVisible } = await import("./library");
    return libraryItemVisible(user, libPrev.itemId);
  }
  const chatPrev = await prisma.prodChatFile.findFirst({
    where: { previewFileId: fileId },
    select: { message: { select: { scopeKey: true } } },
  });
  if (chatPrev) return true;
  return false;
}
