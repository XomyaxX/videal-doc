import { existsSync, readFileSync } from 'node:fs';
/** Стандартные пути DejaVu (как в CRM: src/fonts) — для тестов/запасного варианта. */
export const SYSTEM_DEJAVU = {
    regular: ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/dejavu/DejaVuSans.ttf'],
    bold: ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf'],
};
export function firstExisting(paths) {
    return paths.find((p) => existsSync(p));
}
export function readFont(path) {
    return new Uint8Array(readFileSync(path));
}
let canvasMod;
async function loadCanvas() {
    if (canvasMod === undefined) {
        try {
            canvasMod = await import('@napi-rs/canvas');
        }
        catch {
            canvasMod = null;
        }
    }
    return canvasMod;
}
/** measureText на @napi-rs/canvas с регистрацией тех же TTF, что и для resvg. null — модуль недоступен. */
export async function createMeasureText(fontFiles = []) {
    const c = await loadCanvas();
    if (!c)
        return null;
    for (const f of fontFiles) {
        try {
            c.GlobalFonts.registerFromPath(f);
        }
        catch { /* ignore */ }
    }
    const ctx = c.createCanvas(1, 1).getContext('2d');
    return (text, s) => {
        ctx.font = `${s.italic ? 'italic ' : ''}${s.fontWeight} ${s.fontSize}px "${s.fontFamily}"`;
        return ctx.measureText(text).width;
    };
}
//# sourceMappingURL=fonts.js.map