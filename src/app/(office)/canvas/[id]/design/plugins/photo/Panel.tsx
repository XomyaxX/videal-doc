"use client";

import { useState } from "react";
import { commitUpdate, freshIndex, insertAnchor, type PluginContext } from "@/lib/canvas-design/plugins/api";
import {
  fitImageBox,
  insertPhoto,
  librarySearchUrl,
  parseLibraryPhotos,
  photoUploadName,
  selectedCanvasImage,
  type LibraryPhoto,
} from "@/lib/canvas-design/plugins/photos";
import { postCanvasUpload } from "@/lib/canvas-upload-client";
import { BgRemoveButton } from "../../BgRemoveButton";

export function PhotoPanel({ host }: { host: PluginContext }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<LibraryPhoto[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const photo = selectedCanvasImage(host.ix, host.selected);

  const search = async () => {
    setBusy(true);
    setNote("");
    try {
      const res = await fetch(librarySearchUrl(q));
      const data: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const err = data && typeof data === "object" && "error" in data ? (data as { error?: unknown }).error : null;
        setRows([]);
        setNote(typeof err === "string" ? err : "Библиотека не открылась");
        return;
      }
      const list = parseLibraryPhotos(data);
      setRows(list);
      if (!list.length) setNote("В библиотеке нет таких картинок");
      else setNote(list.length >= 24 ? "Показаны первые 24" : `Найдено: ${list.length}`);
    } catch {
      setRows([]);
      setNote("Нет связи с библиотекой");
    } finally {
      setBusy(false);
    }
  };

  const place = async (item: LibraryPhoto) => {
    if (!host.pageId) {
      host.say("Страница ещё не открыта");
      return;
    }
    setBusy(true);
    host.say("Беру из библиотеки…");
    try {
      const fileRes = await fetch(item.fileUrl);
      if (!fileRes.ok) {
        host.say("Файл библиотеки не открылся");
        return;
      }
      const blob = await fileRes.blob();
      const res = await postCanvasUpload(`/api/canvas/${host.canvasId}/assets`, blob, photoUploadName(item));
      const body = (await res.json().catch(() => ({}))) as { id?: string; width?: number; height?: number; error?: string };
      if (!res.ok || !body.id) {
        host.say(body.error || "Фото не загрузилось");
        return;
      }
      const box = fitImageBox(body.width ?? 0, body.height ?? 0);
      const origin = insertAnchor(host.ix, host.selected, host.pageId);
      const id = insertPhoto(
        host.doc,
        host.pageId,
        origin,
        { assetId: body.id, w: box.w, h: box.h, name: item.name },
        host.stopUndo,
      );
      host.setSelected([id]);
      host.say("Фото вставлено");
    } catch {
      host.say("Нет связи с сервером");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="cv-muted text-[length:var(--cv-fs-11)]">Источник: библиотека CRM. Внешний фотосток не подключён.</p>
      <input
        type="text"
        value={q}
        aria-label="Поиск в библиотеке"
        placeholder="Название"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void search();
        }}
      />
      <button type="button" className="vd-canvas-btn" data-testid="plugin-photo-search" disabled={busy} onClick={() => void search()}>
        Найти
      </button>
      {note ? <p className="cv-muted text-[length:var(--cv-fs-11)]">{note}</p> : null}
      {rows.length ? (
        <ul className="max-h-40 overflow-auto">
          {rows.map((item) => (
            <li key={`${item.itemId}-${item.fileId}`}>
              <button
                type="button"
                className="vd-canvas-btn flex w-full items-center gap-1"
                data-testid="plugin-photo-insert"
                disabled={busy}
                onClick={() => void place(item)}
              >
                {item.thumbUrl ? (
                  <span
                    aria-hidden
                    className="inline-block h-6 w-6 shrink-0 bg-cover bg-center"
                    style={{ backgroundImage: `url(${JSON.stringify(item.thumbUrl)})` }}
                  />
                ) : null}
                {item.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {photo ? (
        <BgRemoveButton
          canvasId={host.canvasId}
          node={photo}
          readOnly={false}
          onPatch={(id, patch) => commitUpdate(host.doc, { [id]: patch }, host.stopUndo)}
          currentAssetId={() => {
            const n = freshIndex(host.doc).byId[photo.id];
            return typeof n?.assetId === "string" ? n.assetId : undefined;
          }}
        />
      ) : (
        <p className="cv-muted text-[length:var(--cv-fs-11)]">Выделите одно фото на холсте, чтобы убрать фон.</p>
      )}
    </div>
  );
}
