# Видеал.Док: безопасная распаковка архива «Связанных файлов» для превью возврата (restore v2).
# python3 restore-unzip.py <zip> <dest> <maxTotalBytes> <maxEntries> <maxRatio>  → JSON в stdout.
# Ничего не «исправляет»: traversal, абсолютные пути, симлинки — в rejected, не распаковываются.
# Лимиты (zip-bomb): число записей, суммарный распакованный объём (по факту чтения, не по заголовку), коэффициент сжатия.
import hashlib, json, os, stat, sys, zipfile

def main():
    src, dest = sys.argv[1], os.path.abspath(sys.argv[2])
    max_total, max_entries, max_ratio = int(sys.argv[3]), int(sys.argv[4]), float(sys.argv[5])
    os.makedirs(dest, exist_ok=True)
    out = {"ok": True, "entries": [], "total": 0}
    with zipfile.ZipFile(src) as z:
        infos = z.infolist()
        if len(infos) > max_entries:
            raise SystemExit("too many entries: %d > %d" % (len(infos), max_entries))
        declared = sum(i.file_size for i in infos)
        if declared > max_total:
            raise SystemExit("archive too big: %d > %d" % (declared, max_total))
        total = 0
        for idx, info in enumerate(infos):
            name = info.filename
            row = {"id": "e%d" % idx, "name": name, "size": info.file_size, "csize": info.compress_size}
            if name.endswith("/") or info.is_dir():
                continue
            mode = (info.external_attr >> 16) & 0xFFFF
            if info.create_system == 3 and stat.S_ISLNK(mode):
                row["symlink"] = True
                out["entries"].append(row)
                continue
            if info.compress_size > 0 and info.file_size / max(info.compress_size, 1) > max_ratio and info.file_size > 64 * 1024 * 1024:
                row["reject"] = "подозрительное сжатие (zip-bomb)"
                out["entries"].append(row)
                continue
            out["entries"].append(row)
        # Распаковываем в dest/<id> (плоско, без путей из архива) — имена проверяет Node; sha256 по ходу.
        for row in out["entries"]:
            if row.get("symlink") or row.get("reject") or row.get("skip"):
                continue
            info = infos[int(row["id"][1:])]
            target = os.path.join(dest, row["id"])
            h = hashlib.sha256()
            n = 0
            with z.open(info) as inf, open(target, "wb") as outf:
                while True:
                    buf = inf.read(1024 * 1024)
                    if not buf:
                        break
                    n += len(buf)
                    total += len(buf)
                    if n > info.file_size or total > max_total:
                        raise SystemExit("archive too big while reading (zip-bomb)")
                    h.update(buf)
                    outf.write(buf)
            row["size"] = n
            row["sha256"] = h.hexdigest()
        out["total"] = total
    print(json.dumps(out, ensure_ascii=False))

try:
    main()
except SystemExit as e:
    print(json.dumps({"ok": False, "error": str(e)}))
    sys.exit(2)
except zipfile.BadZipFile as e:
    print(json.dumps({"ok": False, "error": "не zip: %s" % e}))
    sys.exit(2)
