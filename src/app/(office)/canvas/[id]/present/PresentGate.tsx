"use client";

import dynamic from "next/dynamic";

const PresentScreen = dynamic(async () => (await import("./PresentScreen")).PresentScreen, {
  ssr: false,
  loading: () => (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#1e1e1e",
        color: "#fff",
      }}
    >
      Загружаю показ…
    </div>
  ),
});

export function PresentGate(props: { canvasId: string; title: string; design: boolean; startPage?: string | null }) {
  return <PresentScreen {...props} />;
}
