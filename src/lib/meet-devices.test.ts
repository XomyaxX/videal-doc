import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildGumConstraints,
  classifyMediaError,
  groupDevices,
  httpsUpgradeUrl,
  levelFromTimeDomain,
  loadDevicePrefs,
  mapPermissionState,
  mediaErrorInfo,
  saveDevicePrefs,
  DEVICE_PREF_KEY,
} from "./meet-devices";

describe("classifyMediaError", () => {
  it("считает отсутствие mediaDevices и небезопасный контекст insecure", () => {
    assert.equal(classifyMediaError(null, { hasMediaDevices: false }), "insecure");
    assert.equal(classifyMediaError(null, { isSecureContext: false }), "insecure");
    assert.equal(classifyMediaError({ name: "SecurityError" }), "insecure");
  });
  it("различает NotAllowed / NotFound / NotReadable", () => {
    assert.equal(classifyMediaError({ name: "NotAllowedError" }), "not-allowed");
    assert.equal(classifyMediaError({ name: "PermissionDeniedError" }), "not-allowed");
    assert.equal(classifyMediaError({ name: "NotFoundError" }), "not-found");
    assert.equal(classifyMediaError({ name: "DevicesNotFoundError" }), "not-found");
    assert.equal(classifyMediaError({ name: "OverconstrainedError" }), "not-found");
    assert.equal(classifyMediaError({ name: "NotReadableError" }), "not-readable");
    assert.equal(classifyMediaError({ name: "TrackStartError" }), "not-readable");
  });
  it("неизвестное имя — unknown", () => {
    assert.equal(classifyMediaError({ name: "TypeError" }), "unknown");
    assert.equal(classifyMediaError("oops"), "unknown");
  });
  it("insecure важнее имени ошибки", () => {
    assert.equal(classifyMediaError({ name: "NotAllowedError" }, { isSecureContext: false }), "insecure");
  });
});

describe("mediaErrorInfo", () => {
  it("для NotAllowed даёт инструкцию по замку и повтор", () => {
    const i = mediaErrorInfo("not-allowed");
    assert.match(i.body, /замк/i);
    assert.match(i.body, /Chrome/);
    assert.match(i.body, /Яндекс/);
    assert.match(i.body, /Edge/);
    assert.match(i.body, /Safari/);
    assert.equal(i.retry, true);
    assert.equal(i.httpsHint, false);
  });
  it("для NotFound пишет «микрофон не найден»", () => {
    const i = mediaErrorInfo("not-found");
    assert.match(i.title, /микрофон не найден/i);
    assert.equal(i.retry, true);
  });
  it("для NotReadable упоминает Zoom и Teams", () => {
    const i = mediaErrorInfo("not-readable");
    assert.match(i.body, /Zoom/);
    assert.match(i.body, /Teams/);
  });
  it("для insecure просит https и не предлагает простой retry", () => {
    const i = mediaErrorInfo("insecure");
    assert.match(i.body, /https:\/\//);
    assert.equal(i.httpsHint, true);
    assert.equal(i.retry, false);
  });
});

describe("httpsUpgradeUrl", () => {
  it("меняет http на https и не выдумывает хост", () => {
    assert.equal(httpsUpgradeUrl("http://192.168.1.51/meet/abc"), "https://192.168.1.51/meet/abc");
    assert.equal(httpsUpgradeUrl("http://127.0.0.1:3124/meet/x?y=1"), "https://127.0.0.1:3124/meet/x?y=1");
  });
  it("для уже https и мусора возвращает null", () => {
    assert.equal(httpsUpgradeUrl("https://videal-doc.ru/meet"), null);
    assert.equal(httpsUpgradeUrl("not a url"), null);
    assert.equal(httpsUpgradeUrl(""), null);
  });
});

describe("device prefs", () => {
  it("читает и пишет localStorage", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    assert.deepEqual(loadDevicePrefs(storage), {});
    saveDevicePrefs(storage, { audioInputId: "mic-1", videoInputId: "cam-2", audioOutputId: "spk-3" });
    assert.equal(store.has(DEVICE_PREF_KEY), true);
    assert.deepEqual(loadDevicePrefs(storage), { audioInputId: "mic-1", videoInputId: "cam-2", audioOutputId: "spk-3" });
  });
  it("не падает на битом JSON и пустом storage", () => {
    assert.deepEqual(loadDevicePrefs(null), {});
    const storage = { getItem: () => "{", setItem: () => {} };
    assert.deepEqual(loadDevicePrefs(storage), {});
  });
});

describe("buildGumConstraints", () => {
  it("возвращает null если ничего не просим", () => {
    assert.equal(buildGumConstraints({}, { audio: false, video: false }), null);
  });
  it("подставляет ideal deviceId из prefs", () => {
    const c = buildGumConstraints({ audioInputId: "m1", videoInputId: "c1" }, { audio: true, video: true });
    assert.deepEqual((c!.audio as MediaTrackConstraints).deviceId, { ideal: "m1" });
    assert.deepEqual((c!.video as MediaTrackConstraints).deviceId, { ideal: "c1" });
  });
  it("для аудио-only не просит видео", () => {
    const c = buildGumConstraints({}, { audio: true, video: false });
    assert.equal(c!.audio, true);
    assert.equal(c!.video, false);
  });
});

describe("groupDevices и уровень", () => {
  it("раскладывает устройства по видам и даёт подписи", () => {
    const g = groupDevices([
      { kind: "audioinput", deviceId: "a", label: "Mic" },
      { kind: "videoinput", deviceId: "v", label: "" },
      { kind: "audiooutput", deviceId: "o", label: "Speakers" },
      { kind: "audioinput", deviceId: "", label: "skip" },
    ]);
    assert.equal(g.audioInputs[0].label, "Mic");
    assert.equal(g.videoInputs[0].label, "Камера 1");
    assert.equal(g.audioOutputs[0].deviceId, "o");
  });
  it("считает RMS уровня тишины и пика", () => {
    const quiet = new Uint8Array(8).fill(128);
    assert.equal(levelFromTimeDomain(quiet), 0);
    const peak = new Uint8Array(8).fill(255);
    assert.ok(levelFromTimeDomain(peak) > 50);
    assert.equal(levelFromTimeDomain(new Uint8Array(0)), 0);
  });
  it("mapPermissionState", () => {
    assert.equal(mapPermissionState("granted"), "granted");
    assert.equal(mapPermissionState("denied"), "denied");
    assert.equal(mapPermissionState("prompt"), "prompt");
    assert.equal(mapPermissionState("maybe"), "unknown");
    assert.equal(mapPermissionState(undefined), "unknown");
  });
});
