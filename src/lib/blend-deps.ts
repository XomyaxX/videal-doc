// Blender 5.2 (портативный, /srv/opt) для связей .blend: одна задача за раз, таймаут, сторож памяти, TMPDIR на /srv.
import { spawn } from "child_process";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "fs/promises";
import { constants } from "fs";
import path from "path";
import { assertInside, fileRoot } from "./files";

export type BlendDepRow = {
  type: string;
  name: string;
  filepath: string;
  packed?: boolean;
  source?: string;
  tiles?: number[];
  sequence?: boolean;
};

export type BlendDepsResult = { version: number[]; app: string; rows: BlendDepRow[] };
export type BlendEdit = { type: string; name: string; from: string; to: string };
export type BlendRemapResult = { version: number[]; app: string; applied: BlendEdit[]; saved: boolean; ok?: boolean; error?: string };

const DEFAULT_BIN = "/srv/opt/blender-5.2.4/blender";

export function blenderBin() {
  return process.env.VD_LINKS_BLENDER || DEFAULT_BIN;
}

function scriptPath() {
  return path.join(/* turbopackIgnore: true */ process.cwd(), "scripts", "blend-deps.py");
}

export async function blenderAvailable() {
  if (process.env.VD_LINKS_BLENDER === "off") return false;
  try {
    await access(/* turbopackIgnore: true */ blenderBin(), constants.X_OK);
    await access(/* turbopackIgnore: true */ scriptPath(), constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function memAvailableMb() {
  try {
    const t = await readFile("/proc/meminfo", "utf8");
    const m = /MemAvailable:\s+(\d+)/.exec(t);
    return m ? Math.round(Number(m[1]) / 1024) : 99_999;
  } catch {
    return 99_999;
  }
}

const g = globalThis as unknown as { vdBlenderQueue?: Promise<unknown> };

/** Очередь: одна Blender-задача за раз на процесс CRM. */
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const prev = g.vdBlenderQueue || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  g.vdBlenderQueue = next.catch(() => {});
  return next;
}

async function waitMemory(minMb: number, waitMs: number) {
  const until = Date.now() + waitMs;
  for (;;) {
    const mb = await memAvailableMb();
    if (mb >= minMb) return mb;
    if (Date.now() > until) throw new Error(`Мало памяти для Blender (${mb} МБ свободно, нужно ${minMb})`);
    await new Promise((r) => setTimeout(r, 2000));
  }
}

export async function blenderTmpRoot() {
  const root = path.join(/* turbopackIgnore: true */ fileRoot(), "tmp-blender");
  await mkdir(/* turbopackIgnore: true */ root, { recursive: true });
  return root;
}

async function runBlender(blendAbs: string, args: string[], timeoutMs: number, signal?: { aborted: boolean }) {
  return enqueue(async () => {
    if (signal?.aborted) throw new Error("Отменено");
    await waitMemory(Number(process.env.VD_LINKS_BLENDER_MIN_MB || 2500), 120_000);
    const root = await blenderTmpRoot();
    const tmp = await mkdtemp(assertInside(root, path.join(root, "j-")));
    try {
      const out = path.join(tmp, "out.json");
      const finalArgs = [
        "-n",
        "10",
        blenderBin(),
        "-b",
        "--factory-startup",
        "--disable-autoexec",
        "-noaudio",
        "-t",
        String(process.env.VD_LINKS_BLENDER_THREADS || 4),
        blendAbs,
        "--python-exit-code",
        "3",
        "--python",
        scriptPath(),
        "--",
        ...args.map((a) => (a === "{out}" ? out : a)),
      ];
      await new Promise<void>((resolve, reject) => {
        const child = spawn("nice", finalArgs, {
          stdio: ["ignore", "ignore", "pipe"],
          env: { PATH: process.env.PATH || "/usr/bin:/bin", HOME: tmp, TMPDIR: tmp, TEMP: tmp, LANG: "C.UTF-8" } as unknown as NodeJS.ProcessEnv,
          cwd: tmp,
        });
        let err = "";
        child.stderr?.on("data", (d) => {
          err = (err + String(d)).slice(-1500);
        });
        const poll = setInterval(() => {
          if (signal?.aborted) child.kill("SIGKILL");
        }, 500);
        const t = setTimeout(() => {
          child.kill("SIGKILL");
          reject(new Error("Blender: слишком долго"));
        }, timeoutMs);
        child.on("error", (e) => {
          clearTimeout(t);
          clearInterval(poll);
          reject(e);
        });
        child.on("close", (code) => {
          clearTimeout(t);
          clearInterval(poll);
          if (code === 0) resolve();
          else reject(new Error(`Blender ${code}: ${err.trim().split("\n").slice(-3).join(" ")}`.slice(0, 400)));
        });
      });
      return JSON.parse(await readFile(/* turbopackIgnore: true */ out, "utf8"));
    } finally {
      await rm(/* turbopackIgnore: true */ tmp, { recursive: true, force: true }).catch(() => {});
    }
  });
}

export async function blendDepsViaBlender(blendAbs: string): Promise<BlendDepsResult> {
  const res = (await runBlender(blendAbs, ["deps", "{out}"], Number(process.env.VD_LINKS_DEPS_MS || 240_000))) as BlendDepsResult;
  if (!res || !Array.isArray(res.rows)) throw new Error("Blender не вернул пути");
  return res;
}

/** Переписать пути в КОПИИ .blend (blendAbs — временный файл на /srv). Сохраняет только при изменениях. */
export async function remapViaBlender(
  blendAbs: string,
  edits: BlendEdit[],
  compress: boolean,
  signal?: { aborted: boolean },
): Promise<BlendRemapResult> {
  const specAbs = path.join(path.dirname(blendAbs), `.${path.basename(blendAbs)}.edits.json`);
  await writeFile(/* turbopackIgnore: true */ specAbs, JSON.stringify({ edits, compress }), "utf8");
  try {
    const res = (await runBlender(
      blendAbs,
      ["remap", specAbs, "{out}"],
      Number(process.env.VD_LINKS_REMAP_MS || 900_000),
      signal,
    )) as BlendRemapResult;
    if (res.ok === false) throw new Error(res.error || "Blender не переписал пути");
    return res;
  } finally {
    await rm(/* turbopackIgnore: true */ specAbs, { force: true }).catch(() => {});
    await rm(/* turbopackIgnore: true */ `${blendAbs}1`, { force: true }).catch(() => {});
  }
}
