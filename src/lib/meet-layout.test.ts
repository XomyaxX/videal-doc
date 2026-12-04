import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { crmHttpsUrl, formatCallTime, gridLayout, nameInitials, parseUiState, pickSpeakers } from "./meet-layout";

const URLS = { publicUrl: "https://www.videal-doc.ru", lanUrl: "https://192.168.1.51" };

describe("gridLayout", () => {
  it("1 плитка заполняет область по 16:9", () => {
    const g = gridLayout(1, 1600, 900, { gap: 0 });
    assert.deepEqual([g.cols, g.rows, g.tileW, g.tileH], [1, 1, 1600, 900]);
  });
  it("2 плитки на широком экране — рядом", () => {
    const g = gridLayout(2, 1400, 700);
    assert.equal(g.cols, 2);
    assert.equal(g.rows, 1);
  });
  it("2 плитки на телефоне (портрет) — друг под другом", () => {
    const g = gridLayout(2, 380, 640);
    assert.equal(g.cols, 1);
    assert.equal(g.rows, 2);
  });
  it("6 плиток на 16:9 — 3×2", () => {
    const g = gridLayout(6, 1200, 680);
    assert.deepEqual([g.cols, g.rows], [3, 2]);
    assert.ok(g.tileW * 3 + 16 <= 1200);
    assert.ok(g.tileH * 2 + 8 <= 680);
  });
  it("6 плиток на телефоне — 2×3", () => {
    const g = gridLayout(6, 380, 640);
    assert.deepEqual([g.cols, g.rows], [2, 3]);
  });
  it("плитка всегда 16:9 и влезает в область", () => {
    for (const n of [1, 2, 3, 4, 5, 7, 9, 12, 16]) {
      const g = gridLayout(n, 1000, 600, { gap: 10 });
      assert.ok(Math.abs(g.tileW / g.tileH - 16 / 9) < 0.05, `aspect n=${n}`);
      assert.ok(g.cols * g.rows >= n, `cells n=${n}`);
      assert.ok(g.cols * g.tileW + (g.cols - 1) * 10 <= 1000 + 1, `width n=${n}`);
      assert.ok(g.rows * g.tileH + (g.rows - 1) * 10 <= 600 + 1, `height n=${n}`);
    }
  });
  it("нулевая область и n=0 не ломаются", () => {
    assert.equal(gridLayout(3, 0, 0).tileW, 0);
    assert.equal(gridLayout(0, 800, 450).cols, 1);
  });
});

describe("crmHttpsUrl", () => {
  it("http://192.168.1.51 → https://192.168.1.51 с тем же путём", () => {
    assert.equal(crmHttpsUrl("http://192.168.1.51/meet/abc/room?x=1#h", URLS), "https://192.168.1.51/meet/abc/room?x=1#h");
  });
  it("http по LAN-адресу с портом → LAN https без порта", () => {
    assert.equal(crmHttpsUrl("http://192.168.1.51:3000/meet/abc/room", URLS), "https://192.168.1.51/meet/abc/room");
  });
  it("внешнее имя → https://www.videal-doc.ru", () => {
    assert.equal(crmHttpsUrl("http://videal-doc.ru/meet/abc/room", URLS), "https://www.videal-doc.ru/meet/abc/room");
    assert.equal(crmHttpsUrl("http://www.videal-doc.ru/meet/abc/room", URLS), "https://www.videal-doc.ru/meet/abc/room");
  });
  it("уже https — ссылки нет", () => {
    assert.equal(crmHttpsUrl("https://192.168.1.51/meet/abc/room", URLS), null);
  });
  it("без настроек — только смена схемы", () => {
    assert.equal(crmHttpsUrl("http://192.168.1.51/meet/a", {}), "https://192.168.1.51/meet/a");
  });
  it("нет LAN-адреса в настройках — LAN тоже ведём на публичный", () => {
    assert.equal(crmHttpsUrl("http://192.168.1.51/meet/a", { publicUrl: URLS.publicUrl }), "https://www.videal-doc.ru/meet/a");
  });
  it("некорректные настройки (не https) игнорируются", () => {
    assert.equal(crmHttpsUrl("http://x.ru/a", { publicUrl: "http://x.ru" }), "https://x.ru/a");
  });
  it("мусор на входе — null", () => {
    assert.equal(crmHttpsUrl("not a url", URLS), null);
  });
});

describe("мелочи интерфейса", () => {
  it("nameInitials", () => {
    assert.equal(nameInitials("Бояренок Евгения Анатольевна"), "БЕ");
    assert.equal(nameInitials("Пётр"), "П");
    assert.equal(nameInitials("Иван (гость)"), "И");
    assert.equal(nameInitials(""), "?");
  });
  it("formatCallTime", () => {
    assert.equal(formatCallTime(0), "00:00");
    assert.equal(formatCallTime(65_000), "01:05");
    assert.equal(formatCallTime(3_725_000), "1:02:05");
    assert.equal(formatCallTime(-5), "00:00");
  });
  it("pickSpeakers — по порогу, громкий первым", () => {
    assert.deepEqual(pickSpeakers({ a: 5, b: 40, c: 20 }), ["b", "c"]);
    assert.deepEqual(pickSpeakers({}), []);
  });
  it("parseUiState принимает только известные поля", () => {
    assert.deepEqual(parseUiState('{"rec":true}'), { rec: true });
    assert.deepEqual(parseUiState({ hand: false, react: "👍" }), { hand: false, react: "👍" });
    assert.equal(parseUiState({ react: "<script>" }), null);
    assert.equal(parseUiState("{bad"), null);
    assert.equal(parseUiState(null), null);
  });
});
