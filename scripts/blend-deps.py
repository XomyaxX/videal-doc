# Видеал.Док: внешние пути .blend через bpy (Blender 5.2, -b --factory-startup, автозапуск скриптов выключен).
# Режимы (после «--»):
#   deps   <out.json>               — пути локальных блоков (library, image, sound, movieclip, cache_file, volume, font) + кэши модификаторов
#   remap  <edits.json> <out.json>  — переписать пути по списку правок и сохранить ТОЛЬКО если что-то изменилось
#   verify <out.json>               — отсутствующие файлы (library/image/sound/movieclip/cache_file/volume) по пути на диске
import bpy, json, os, sys

COLLS = ("libraries", "images", "sounds", "movieclips", "cache_files", "volumes", "fonts")

def args():
    a = sys.argv
    return a[a.index("--") + 1:] if "--" in a else []

def rows():
    out = []
    for coll in COLLS:
        for idb in getattr(bpy.data, coll):
            if coll != "libraries" and idb.library is not None:
                continue
            fp = getattr(idb, "filepath", "") or ""
            if not fp or fp.startswith("<"):
                continue
            r = {"type": coll, "name": idb.name, "filepath": fp}
            pf = getattr(idb, "packed_file", None)
            r["packed"] = bool(pf) or bool(getattr(idb, "packed_files", None) and len(idb.packed_files))
            if coll == "images":
                r["source"] = idb.source
                if idb.source == "TILED":
                    r["tiles"] = [t.number for t in idb.tiles]
            if coll == "movieclips":
                r["source"] = idb.source
            if coll == "volumes":
                r["sequence"] = bool(getattr(idb, "is_sequence", False))
            if coll == "libraries":
                r["parent"] = idb.parent.name if getattr(idb, "parent", None) else ""
            out.append(r)
    for ob in bpy.data.objects:
        if ob.library is not None:
            continue
        for md in getattr(ob, "modifiers", []):
            d = None
            if md.type == "FLUID" and md.fluid_type == "DOMAIN":
                d = md.domain_settings.cache_directory
            elif md.type == "OCEAN" and getattr(md, "use_foam", False) or md.type == "OCEAN" and getattr(md, "filepath", ""):
                d = getattr(md, "filepath", "")
            if d:
                out.append({"type": "cache_dir", "name": f"{ob.name}/{md.name}", "filepath": d, "packed": False})
    return out

def absof(idb_type, fp, lib=None):
    try:
        return os.path.normpath(bpy.path.abspath(fp.replace("\\", "/") if fp.startswith("//") else fp, library=lib))
    except Exception:
        return fp

def main():
    a = args()
    mode = a[0]
    res = {"ok": True, "version": list(bpy.data.version), "app": bpy.app.version_string, "file": bpy.data.filepath}
    if mode == "deps":
        res["rows"] = rows()
        json.dump(res, open(a[1], "w", encoding="utf-8"), ensure_ascii=False)
        return
    if mode == "verify":
        miss, seen = [], 0
        for r in rows():
            if r["type"] in ("fonts", "cache_dir") or r.get("packed"):
                continue
            seen += 1
            fp = r["filepath"]
            ab = absof(r["type"], fp)
            ok = True
            if r["type"] == "images" and r.get("source") == "TILED":
                tiles = r.get("tiles") or [1001]
                for t in tiles:
                    p = ab.replace("<UDIM>", str(t)).replace("<UVTILE>", "u%d_v%d" % ((t - 1001) % 10 + 1, (t - 1001) // 10 + 1))
                    if not os.path.exists(p):
                        ok = False
            else:
                ok = os.path.exists(ab)
            if not ok:
                miss.append({"type": r["type"], "name": r["name"], "filepath": fp, "abs": ab})
        res["checked"] = seen
        res["missing"] = miss
        json.dump(res, open(a[1], "w", encoding="utf-8"), ensure_ascii=False)
        return
    if mode == "remap":
        spec = json.load(open(a[1], encoding="utf-8"))
        edits = spec.get("edits", [])
        done = []
        if tuple(bpy.data.version[:2]) > tuple(bpy.app.version[:2]):
            res.update(ok=False, error="file newer than Blender", saved=False)
            json.dump(res, open(a[2], "w", encoding="utf-8"), ensure_ascii=False)
            return
        for e in edits:
            coll = getattr(bpy.data, e["type"], None)
            if coll is None:
                continue
            idb = coll.get(e["name"]) if e["type"] == "libraries" else next((x for x in coll if x.name == e["name"] and x.library is None), None)
            if idb is None or idb.filepath != e["from"]:
                continue
            idb.filepath = e["to"]
            done.append(e)
        saved = False
        if done:
            bpy.ops.wm.save_mainfile(filepath=bpy.data.filepath, compress=bool(spec.get("compress")), relative_remap=False)
            saved = True
        res.update(applied=done, saved=saved)
        json.dump(res, open(a[2], "w", encoding="utf-8"), ensure_ascii=False)
        return
    raise SystemExit("unknown mode")

try:
    main()
except SystemExit:
    raise
except Exception as ex:
    print("blend-deps error:", repr(ex), file=sys.stderr)
    sys.exit(3)
