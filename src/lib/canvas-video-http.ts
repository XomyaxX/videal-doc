/** Content-Disposition для ассета Холста: видео и оригинал GIF — inline, чтобы плеер мог их читать. */
export function assetContentDisposition(mime: string, download: boolean, name: string): string {
  const m = (mime || "").toLowerCase();
  const inline = !download || m.startsWith("video/") || m === "image/gif" || m.startsWith("image/gif;");
  return `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name || "file")}`;
}
