// Возврат v2: право записи по КАЖДОМУ целевому пути архива (превью и применение).
// Папочных прав в CRM нет: право писать в Data — это data.work (как у «Загрузить» / «Заменить файл»), оно проверяется
// в restoreAccess(). Здесь — то, что реально решает на сервере: путь внутри Data, не служебный, и процесс CRM может записать
// (у папки-родителя есть право записи; если файл уже есть — он не только для чтения). Иначе — «нет права записи».
import { constants } from "fs";
import { access, stat } from "fs/promises";
import path from "path";
import { assertInside } from "../files";

export const NO_WRITE_LABEL = "нет права записи";

/** null — можно писать; строка — почему нельзя (для пометки в превью и ошибки применения). */
export async function writeDenied(dataRoot: string, rel: string): Promise<string | null> {
  const root = path.resolve(dataRoot);
  const parts = rel.split("/").filter(Boolean);
  if (!parts.length) return `${NO_WRITE_LABEL}: пустой путь`;
  if (parts.some((p) => p.startsWith("."))) return `${NO_WRITE_LABEL}: служебная папка`;
  let abs: string;
  try {
    abs = assertInside(root, path.join(root, ...parts));
  } catch {
    return `${NO_WRITE_LABEL}: вне Data`;
  }
  // Файл уже есть — он должен быть доступен на запись (не «только чтение» на сервере).
  const st = await stat(abs).catch(() => null);
  if (st?.isFile()) {
    try {
      await access(abs, constants.W_OK);
    } catch {
      return `${NO_WRITE_LABEL}: файл на сервере только для чтения`;
    }
  }
  // Ближайшая существующая папка-предок должна быть доступна на запись (туда кладём tmp и делаем rename / mkdir).
  let dir = path.dirname(abs);
  for (;;) {
    const d = await stat(dir).catch(() => null);
    if (d) {
      if (!d.isDirectory()) return `${NO_WRITE_LABEL}: на пути файл вместо папки`;
      try {
        await access(dir, constants.W_OK | constants.X_OK);
        return null;
      } catch {
        const relDir = path.relative(root, dir).split(path.sep).join("/") || "Data";
        return `${NO_WRITE_LABEL}: папка ${relDir} закрыта для записи`;
      }
    }
    const up = path.dirname(dir);
    if (up === dir || !up.startsWith(root)) return `${NO_WRITE_LABEL}: нет папки`;
    dir = up;
  }
}
