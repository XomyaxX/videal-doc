// Возврат v2: применение шагов к Data — проверка, версии, атомарная замена, откат всех уже сделанных шагов при сбое.
// Без БД и без Blender — вызывающий код готовит staged-файлы (после перепривязки путей) и пишет аудит.
import { createHash } from "crypto";
import { createReadStream } from "fs";
import { statfs } from "fs/promises";
import type { FinalStep } from "./match";
import { atomicPlace, newId, parkAdded, safeTargetAbs, storeVersion, storedAbs } from "./fsops";

export type StagedStep = FinalStep & { srcAbs: string; newSha256: string; newSize: number };

export type AppliedRecord = {
  step: StagedStep;
  abs: string;
  oldSha256: string;
  oldSize: number;
  versionId: string;
  storedRel: string;
};

export class RestoreFailed extends Error {
  constructor(
    message: string,
    public applied: AppliedRecord[],
    public rolledBack: number,
    public rollbackErrors: string[],
  ) {
    super(message);
  }
}

export function sha256Of(abs: string) {
  return new Promise<string>((resolve, reject) => {
    const h = createHash("sha256");
    const s = createReadStream(abs);
    s.on("data", (d) => h.update(d));
    s.on("error", reject);
    s.on("end", () => resolve(h.digest("hex")));
  });
}

async function freeBytes(dir: string) {
  const st = await statfs(dir);
  return Number(st.bavail) * Number(st.bsize);
}

/** Проверки до первой записи: цели внутри Data, не симлинки, «заменит» — файл не менялся после превью, «добавит» — там пусто, место есть. */
export async function precheckSteps(dataRoot: string, steps: StagedStep[], reserveBytes = 1024 * 1024 * 1024) {
  const errors: string[] = [];
  let need = 0;
  for (const s of steps) {
    try {
      const t = await safeTargetAbs(dataRoot, s.target);
      if (s.kind === "replace") {
        if (!t.exists) errors.push(`${s.target}: файла уже нет на сервере — повторите превью`);
        else if (s.oldSha256 && (await sha256Of(t.abs)) !== s.oldSha256) errors.push(`${s.target}: файл изменился после превью — повторите превью`);
      } else if (t.exists) errors.push(`${s.target}: файл уже появился на сервере — повторите превью`);
      need += s.newSize;
    } catch (e) {
      errors.push(`${s.target}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  try {
    const free = await freeBytes(dataRoot);
    if (free < need + reserveBytes) errors.push(`Мало места в Data: свободно ${Math.round(free / 1e9)} ГБ, нужно ${Math.round((need + reserveBytes) / 1e9)} ГБ`);
  } catch {
    /* statfs недоступен — не блокируем */
  }
  return errors;
}

/**
 * Применить шаги. Порядок на файл: старая версия → .vd-versions (hardlink/копия), новая — tmp рядом + rename (атомарно).
 * Любая ошибка → откат всех уже применённых шагов в обратном порядке (заменённые — из версии, добавленные — перенос в
 * .vd-versions/<runId>-rolled-back), ничего не удаляется. fault — только для тестов/репетиции (сбой после шага i).
 */
export async function applySteps(opts: {
  dataRoot: string;
  runId: string;
  steps: StagedStep[];
  fault?: (index: number) => void;
  onProgress?: (index: number, total: number, rel: string) => void;
}): Promise<AppliedRecord[]> {
  const applied: AppliedRecord[] = [];
  try {
    for (let i = 0; i < opts.steps.length; i++) {
      const s = opts.steps[i];
      opts.onProgress?.(i + 1, opts.steps.length, s.target);
      const t = await safeTargetAbs(opts.dataRoot, s.target);
      if (s.kind === "replace") {
        if (!t.exists) throw new Error(`${s.target}: файла нет на сервере`);
        const oldSha = await sha256Of(t.abs);
        if (s.oldSha256 && oldSha !== s.oldSha256) throw new Error(`${s.target}: файл изменился после превью`);
        const versionId = newId("v");
        const v = await storeVersion(opts.dataRoot, t.abs, versionId);
        await atomicPlace(s.srcAbs, t.abs, opts.runId);
        applied.push({ step: s, abs: t.abs, oldSha256: oldSha, oldSize: t.size, versionId, storedRel: v.storedRel });
      } else {
        if (t.exists) throw new Error(`${s.target}: файл уже есть`);
        await atomicPlace(s.srcAbs, t.abs, opts.runId);
        applied.push({ step: s, abs: t.abs, oldSha256: "", oldSize: 0, versionId: "", storedRel: "" });
      }
      opts.fault?.(i);
    }
    return applied;
  } catch (e) {
    const rollbackErrors: string[] = [];
    let rolledBack = 0;
    for (const rec of [...applied].reverse()) {
      try {
        if (rec.storedRel) await atomicPlace(storedAbs(opts.dataRoot, rec.storedRel), rec.abs, `${opts.runId}-rb`);
        else await parkAdded(opts.dataRoot, rec.abs, opts.runId);
        rolledBack += 1;
      } catch (err) {
        rollbackErrors.push(`${rec.step.target}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    throw new RestoreFailed(e instanceof Error ? e.message : String(e), applied, rolledBack, rollbackErrors);
  }
}
