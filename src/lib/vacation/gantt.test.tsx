import assert from "node:assert/strict";
import test from "node:test";
import zlib from "node:zlib";
import type { VacationPerson } from "./types";

// jsdom тянет undici с zstd (zlib.createZstdDecompress, Node ≥ 22.15). На Node 20 (прод 51) тест пропускается, на Node 24 проходит.
const NO_ZSTD = typeof (zlib as unknown as Record<string, unknown>).createZstdDecompress !== "function";

test("перетаскивание в занятый день возвращает полоску и открывает окно", { skip: NO_ZSTD && "нужен Node ≥ 22.15 для jsdom" }, async () => {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { pretendToBeVisual: true });
  const define = (key: string, value: unknown) => {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  };
  define("window", dom.window);
  define("document", dom.window.document);
  define("HTMLElement", dom.window.HTMLElement);
  define("Node", dom.window.Node);
  define("Element", dom.window.Element);
  define("DocumentFragment", dom.window.DocumentFragment);
  define("IS_REACT_ACT_ENVIRONMENT", true);
  define("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 1;
  });
  define("cancelAnimationFrame", () => {});
  if (typeof dom.window.PointerEvent !== "function") {
    dom.window.PointerEvent = class PointerEvent extends dom.window.MouseEvent {
      constructor(type: string, props?: MouseEventInit) {
        super(type, props);
      }
    } as unknown as typeof PointerEvent;
  }
  define("PointerEvent", dom.window.PointerEvent);
  define("MouseEvent", dom.window.MouseEvent);
  const win = dom.window;

  const { createRoot } = await import("react-dom/client");
  const { act } = await import("react");
  const { DAY_W, VacationGantt } = await import("../../app/(office)/documents/vacations/VacationGantt");

  const people: VacationPerson[] = [
    { userId: "u1", name: "Аня", hireYmd: "2026-01-15", allowance: 28, priorUsed: 0, position: "", department: "", personnelNumber: "", lastName: "Аня", firstName: "А", middleName: "" },
    { userId: "u2", name: "Боря", hireYmd: "2026-01-15", allowance: 28, priorUsed: 0, position: "", department: "", personnelNumber: "", lastName: "Боря", firstName: "Б", middleName: "" },
  ];
  let commits = 0;
  const rootEl = win.document.getElementById("root");
  assert.ok(rootEl);
  const root = createRoot(rootEl);
  await act(async () => {
    root.render(
      <VacationGantt
        year={2027}
        people={people}
        periods={[
          { id: "a", userId: "u1", startYmd: "2027-04-01", endYmd: "2027-04-14", source: "manual" },
          { id: "b", userId: "u2", startYmd: "2027-06-01", endYmd: "2027-06-14", source: "manual" },
        ]}
        holidays={[]}
        blackouts={[]}
        limit={1}
        mode="simultaneous"
        actorId="u2"
        canEditUser={(id) => id === "u2"}
        onCommit={async () => {
          commits += 1;
          return { ok: true };
        }}
      />,
    );
  });

  const bar = win.document.querySelector('[data-testid="vac-bar"][data-user="u2"]') as HTMLElement | null;
  assert.ok(bar);
  assert.equal(bar.dataset.start, "2027-06-01");
  const delta = -daysBetween("2027-04-01", "2027-06-01");
  await act(async () => {
    bar.dispatchEvent(new win.PointerEvent("pointerdown", { bubbles: true, clientX: 500, pointerId: 1 }));
  });
  await act(async () => {
    win.dispatchEvent(new win.PointerEvent("pointerup", { bubbles: true, clientX: 500 + delta * DAY_W, pointerId: 1 }));
  });

  const popup = win.document.querySelector('[data-testid="vac-popup"]');
  assert.ok(popup, "окно отказа должно открыться");
  assert.match(popup.textContent || "", /В это время отпуск выбрать нельзя/);
  assert.match(popup.textContent || "", /Аня/);
  const after = win.document.querySelector('[data-testid="vac-bar"][data-user="u2"]') as HTMLElement;
  assert.equal(after.dataset.start, "2027-06-01");
  assert.equal(commits, 0);
  await act(async () => {
    root.unmount();
  });
});

function daysBetween(start: string, end: string) {
  const a = start.split("-").map(Number);
  const b = end.split("-").map(Number);
  const da = Date.UTC(a[0], a[1] - 1, a[2]);
  const db = Date.UTC(b[0], b[1] - 1, b[2]);
  return Math.round((db - da) / 86400000);
}
