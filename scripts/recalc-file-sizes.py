#!/usr/bin/env python3
"""Пересчёт полей размера файла по stat на диске.

Не удаляет строки. Обновляет только поле размера.
Режимы:
  --dry-run   только отчёт (по умолчанию)
  --apply     записать новые размеры, файл отката --rollback-out
  --rollback FILE   вернуть старые значения из файла отката

Строки с size=2147483647 и любые несовпадения с диском — кандидаты.
Файлов нет на диске — только в отчёт, БД не меняется.
"""
from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
from pathlib import Path

INT_MAX = 2_147_483_647
# Разница до 32 байт у шифротекста чата (тег GCM) не считаем расхождением, если размер не обрезан.
GCM_SLOP = 32


def load_env(app: Path) -> dict[str, str]:
    env = dict(os.environ)
    p = app / ".env"
    if not p.is_file():
        return env
    for raw in p.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        v = v.strip().strip('"').strip("'")
        env.setdefault(k.strip(), v)
    return env


def resolve_db(app: Path, env: dict[str, str], override: str | None) -> Path:
    if override:
        return Path(override).resolve()
    url = env.get("DATABASE_URL") or "file:./data/videal.db"
    if url.startswith("file:"):
        rel = url[5:]
        p = Path(rel)
        if not p.is_absolute():
            p = (app / p).resolve()
        return p
    raise SystemExit(f"STOP: не-sqlite DATABASE_URL ({url.split(':',1)[0]})")


def file_root(app: Path, env: dict[str, str]) -> Path:
    raw = env.get("FILE_ROOT") or str(app / "data" / "files")
    p = Path(raw)
    if not p.is_absolute():
        p = (app / p).resolve()
    return p


def share_root(env: dict[str, str]) -> Path | None:
    raw = env.get("SHARE_ROOT") or ""
    if not raw:
        return None
    return Path(raw).resolve()


def safe_join(root: Path, rel: str) -> Path | None:
    if not rel or ".." in rel.replace("\\", "/").split("/") or Path(rel).is_absolute():
        return None
    abs_p = (root / rel).resolve()
    try:
        abs_p.relative_to(root.resolve())
    except ValueError:
        return None
    return abs_p


def abs_or_join(root: Path, raw: str) -> Path | None:
    if not raw:
        return None
    p = Path(raw)
    if p.is_absolute():
        # абсолютный путь как в Job/Task/Library: только если файл существует или путь не выходит в /
        return p
    return safe_join(root, raw)


def tables(con: sqlite3.Connection) -> set[str]:
    return {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}


def collect(con: sqlite3.Connection, app: Path, env: dict[str, str]) -> list[dict]:
    fr = file_root(app, env)
    share = share_root(env)
    have = tables(con)
    stored_paths: dict[str, str] = {}
    if "StoredFile" in have:
        for i, pth in con.execute("SELECT id, path FROM StoredFile"):
            stored_paths[i] = pth or ""

    out: list[dict] = []

    def add(table: str, id_: str, field: str, old, path: Path | None, slop: int = 0, extra: dict | None = None):
        rec = {
            "table": table,
            "id": id_,
            "field": field,
            "old": 0,
            "path": str(path) if path else "",
            "extra": extra or {},
        }
        try:
            rec["old"] = int(old)
        except (TypeError, ValueError):
            rec["old"] = 0
            rec["old_raw"] = old
        if path is None and rec["old"] == 0 and table != "DataRestoreRun":
            return
        if path is None or not path:
            rec["status"] = "missing"
            rec["new"] = rec["old"]
            rec["note"] = "нет пути"
            out.append(rec)
            return
        if not path.is_file():
            rec["status"] = "missing"
            rec["new"] = rec["old"]
            rec["note"] = "файла нет на диске"
            out.append(rec)
            return
        new = path.stat().st_size
        rec["new"] = int(new)
        if rec["old"] == INT_MAX or (new != rec["old"] and abs(new - rec["old"]) > slop):
            rec["status"] = "update"
        else:
            rec["status"] = "ok"
        out.append(rec)

    if "StoredFile" in have:
        for row in con.execute("SELECT id, size, path FROM StoredFile"):
            add("StoredFile", row[0], "size", row[1], safe_join(fr, row[2] or ""))

    if "ChatBlob" in have:
        for row in con.execute("SELECT id, size, path FROM ChatBlob"):
            add("ChatBlob", row[0], "size", row[1], safe_join(fr, row[2] or ""), slop=GCM_SLOP)

    if "CanvasCommentAttachment" in have:
        for row in con.execute("SELECT id, size, storedFileId FROM CanvasCommentAttachment"):
            rel = stored_paths.get(row[2] or "", "")
            add("CanvasCommentAttachment", row[0], "size", row[1], safe_join(fr, rel) if rel else None)

    if "JobMessageFile" in have:
        for row in con.execute("SELECT id, size, absPath, fileId FROM JobMessageFile"):
            p = abs_or_join(fr, row[2] or "")
            if p is None and row[3]:
                p = safe_join(fr, stored_paths.get(row[3], ""))
            add("JobMessageFile", row[0], "size", row[1], p)

    if "ProdChatFile" in have:
        for row in con.execute("SELECT id, size, absPath, fileId FROM ProdChatFile"):
            p = abs_or_join(fr, row[2] or "")
            if p is None and row[3]:
                p = safe_join(fr, stored_paths.get(row[3], ""))
            add("ProdChatFile", row[0], "size", row[1], p)

    if "TaskFile" in have:
        for row in con.execute("SELECT id, size, absPath FROM TaskFile"):
            add("TaskFile", row[0], "size", row[1], abs_or_join(fr, row[2] or ""))

    if "LibraryItem" in have:
        for row in con.execute("SELECT id, size, absPath, fileId FROM LibraryItem"):
            p = abs_or_join(fr, row[2] or "")
            if p is None and row[3]:
                p = safe_join(fr, stored_paths.get(row[3], ""))
            add("LibraryItem", row[0], "size", row[1], p)

    if "LibraryFile" in have:
        for row in con.execute("SELECT id, size, absPath, fileId FROM LibraryFile"):
            p = abs_or_join(fr, row[2] or "")
            if p is None and row[3]:
                p = safe_join(fr, stored_paths.get(row[3], ""))
            add("LibraryFile", row[0], "size", row[1], p)

    if "TrainingFile" in have:
        # size — String; путь относительный, часто от SHARE_ROOT или FILE_ROOT/training
        for row in con.execute("SELECT id, size, relPath FROM TrainingFile"):
            rel = row[2] or ""
            p = None
            if share:
                p = safe_join(share, rel)
            if p is None:
                p = safe_join(fr, rel) or (safe_join(fr, "training/" + rel) if rel and ".." not in rel else None)
            add("TrainingFile", row[0], "size", row[1], p)

    if "DataFileVersion" in have:
        if not share:
            for row in con.execute("SELECT id, size FROM DataFileVersion"):
                add("DataFileVersion", row[0], "size", row[1], None, extra={"note": "нет SHARE_ROOT"})
        else:
            for row in con.execute("SELECT id, size, storedRel FROM DataFileVersion"):
                add("DataFileVersion", row[0], "size", row[1], safe_join(share, row[2] or ""))

    if "DataRestoreRun" in have:
        # архив после применения обычно уже не на диске; в отчёт — только обрезанные (пересчитать нечем)
        for row in con.execute("SELECT id, archiveSize, archiveName, archiveSha256 FROM DataRestoreRun"):
            if int(row[1] or 0) == INT_MAX:
                add("DataRestoreRun", row[0], "archiveSize", row[1], None, extra={"archiveName": row[2] or ""})

    if "CanvasFile" in have:
        for row in con.execute("SELECT id, docSize, docPath FROM CanvasFile"):
            add("CanvasFile", row[0], "docSize", row[1], safe_join(fr, row[2] or ""))

    if "CanvasVersion" in have:
        for row in con.execute("SELECT id, docSize, docPath FROM CanvasVersion"):
            add("CanvasVersion", row[0], "docSize", row[1], safe_join(fr, row[2] or ""))

    return out


def apply_updates(con: sqlite3.Connection, changes: list[dict], value_key: str) -> int:
    n = 0
    for rec in changes:
        if rec.get("status") != "update":
            continue
        table, field, id_ = rec["table"], rec["field"], rec["id"]
        val = rec[value_key]
        # TrainingFile.size — TEXT
        if table == "TrainingFile":
            con.execute(f'UPDATE "{table}" SET "{field}"=? WHERE id=?', (str(val), id_))
        else:
            con.execute(f'UPDATE "{table}" SET "{field}"=? WHERE id=?', (int(val), id_))
        n += 1
    return n


def main() -> int:
    ap = argparse.ArgumentParser(description="Пересчёт size/docSize/archiveSize по stat")
    ap.add_argument("--app", default="/srv/videal-edo", help="корень приложения (для .env, FILE_ROOT)")
    ap.add_argument("--db", default="", help="путь к sqlite (по умолчанию из .env)")
    ap.add_argument("--dry-run", action="store_true", help="только отчёт, БД не менять")
    ap.add_argument("--apply", action="store_true", help="записать новые размеры")
    ap.add_argument("--rollback", default="", help="файл отката (вернуть old)")
    ap.add_argument("--rollback-out", default="", help="куда писать файл отката при --apply")
    ap.add_argument("--report", default="", help="JSON отчёт")
    args = ap.parse_args()

    if args.apply and args.rollback:
        print("STOP: --apply и --rollback вместе нельзя", file=sys.stderr)
        return 2
    if not args.apply and not args.rollback:
        args.dry_run = True

    app = Path(args.app).resolve()
    env = load_env(app)

    if args.rollback:
        payload = json.loads(Path(args.rollback).read_text(encoding="utf-8"))
        db = Path(payload.get("db") or resolve_db(app, env, args.db or None))
        changes = payload["changes"]
        con = sqlite3.connect(str(db))
        try:
            n = 0
            for rec in changes:
                if rec.get("status") != "update":
                    continue
                rec = dict(rec)
                rec["status"] = "update"
                n += 1
            # restore old values
            restored = []
            for rec in changes:
                if rec.get("status") != "update":
                    continue
                restored.append({**rec, "status": "update"})
            apply_updates(con, restored, "old")
            con.commit()
        finally:
            con.close()
        print(f"ROLLBACK sizes: restored {n} rows in {db}")
        return 0

    db = resolve_db(app, env, args.db or None)
    if not db.is_file():
        print(f"STOP: нет БД {db}", file=sys.stderr)
        return 2
    uri = f"file:{db}?mode={'ro' if args.dry_run else 'rw'}"
    con = sqlite3.connect(uri, uri=True)
    try:
        rows = collect(con, app, env)
        updates = [r for r in rows if r["status"] == "update"]
        missing = [r for r in rows if r["status"] == "missing"]
        report = {
            "db": str(db),
            "app": str(app),
            "dry_run": bool(args.dry_run),
            "checked": len(rows),
            "update_count": len(updates),
            "missing_count": len(missing),
            "clamped_count": sum(1 for r in rows if r["old"] == INT_MAX),
            "changes": updates,
            "missing": [
                {"table": r["table"], "id": r["id"], "field": r["field"], "old": r["old"], "path": r["path"], "note": r.get("note", "")}
                for r in missing
            ],
        }
        if args.report:
            Path(args.report).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"checked={report['checked']} update={report['update_count']} missing={report['missing_count']} clamped={report['clamped_count']} db={db}")
        for r in updates:
            print(f"  {r['table']}.{r['field']} {r['id']} {r['old']} -> {r['new']}  {r['path']}")
        if args.dry_run:
            return 0
        rb_path = Path(args.rollback_out) if args.rollback_out else db.with_name(db.name + ".size-rollback.json")
        rb_path.write_text(json.dumps({"db": str(db), "changes": updates}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        n = apply_updates(con, updates, "new")
        con.commit()
        print(f"APPLY: updated {n} rows, rollback file {rb_path}")
        return 0
    finally:
        con.close()


if __name__ == "__main__":
    raise SystemExit(main())
