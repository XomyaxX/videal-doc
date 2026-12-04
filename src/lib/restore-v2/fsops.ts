// Возврат v2: файловые операции внутри Data — версии (.vd-versions), атомарная запись (tmp + rename), откат. Без БД — тестируется на tmp.
import { constants } from "fs";
import { copyFile, link, lstat, mkdir, realpath, rename, stat } from "fs/promises";
import path from "path";
import { randomBytes } from "crypto";
import { assertInside } from "../files";

export const VERSIONS_DIR = ".vd-versions";

export function newId(prefix: string) {
  return `${prefix}${Date.now().toString(36)}${randomBytes(5).toString("hex")}`;
}

/** Абсолютный путь внутри Data для уже нормализованного rel (normalizeRel) + проверка: родитель — не симлинк наружу, цель — не симлинк. */
export async function safeTargetAbs(dataRoot: string, rel: string) {
  const root = path.resolve(dataRoot);
  const abs = assertInside(root, path.join(root, ...rel.split("/").filter(Boolean)));
  // Ближайший существующий предок должен реально лежать внутри Data (защита от симлинка-папки).
  let probe = path.dirname(abs);
  for (;;) {
    try {
      const real = await realpath(probe);
      assertInside(await realpath(root), real);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("Некорректный путь (вне Data)");
      const up = path.dirname(probe);
      if (up === probe) throw new Error("Некорректный путь");
      probe = up;
    }
  }
  try {
    const st = await lstat(abs);
    if (st.isSymbolicLink()) throw new Error(`Цель — симлинк, не трогаем: ${rel}`);
    if (st.isDirectory()) throw new Error(`Там папка: ${rel}`);
    return { abs, exists: true, size: st.size };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { abs, exists: false, size: 0 };
    throw e;
  }
}

export function versionsRoot(dataRoot: string) {
  return path.join(path.resolve(dataRoot), VERSIONS_DIR);
}

/** Сохранить текущий файл в версии: hardlink (мгновенно, место не тратит), при EXDEV/EPERM — копия. Исходник не трогаем. */
export async function storeVersion(dataRoot: string, abs: string, versionId: string) {
  const root = versionsRoot(dataRoot);
  const name = path.basename(abs);
  const dir = assertInside(root, path.join(root, versionId));
  await mkdir(dir, { recursive: true });
  const dest = assertInside(dir, path.join(dir, name));
  try {
    await link(abs, dest);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== "EXDEV" && code !== "EPERM" && code !== "ENOTSUP" && code !== "EOPNOTSUPP" && code !== "EMLINK") throw e;
    await copyFile(abs, dest, constants.COPYFILE_EXCL);
  }
  return { abs: dest, storedRel: `${VERSIONS_DIR}/${versionId}/${name}` };
}

export function storedAbs(dataRoot: string, storedRel: string) {
  const root = versionsRoot(dataRoot);
  const parts = storedRel.split("/");
  if (parts[0] !== VERSIONS_DIR || parts.length !== 3 || parts.some((p) => !p || p === "..")) throw new Error("Некорректная версия");
  return assertInside(root, path.join(root, parts[1], parts[2]));
}

/** Атомарно положить srcAbs в destAbs: копия во временный файл рядом (та же папка → тот же диск) и rename. */
export async function atomicPlace(srcAbs: string, destAbs: string, tag: string) {
  const dir = path.dirname(destAbs);
  await mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(destAbs)}.vd-restore-${tag}.tmp`);
  await copyFile(srcAbs, tmp);
  try {
    await rename(tmp, destAbs);
  } catch (e) {
    // tmp остаётся скрытым файлом рядом — переносим его в версии вызывающий код не обязан; сообщаем ошибку.
    throw e;
  }
}

/** Убрать добавленный файл без удаления: перенос в .vd-versions/<runId>-rolled-back/. */
export async function parkAdded(dataRoot: string, abs: string, runId: string) {
  const root = versionsRoot(dataRoot);
  const dir = assertInside(root, path.join(root, `${runId}-rolled-back`));
  await mkdir(dir, { recursive: true });
  let dest = assertInside(dir, path.join(dir, path.basename(abs)));
  for (let i = 1; i < 50; i++) {
    try {
      await stat(dest);
      dest = assertInside(dir, path.join(dir, `${i}-${path.basename(abs)}`));
    } catch {
      break;
    }
  }
  await rename(abs, dest);
  return dest;
}
