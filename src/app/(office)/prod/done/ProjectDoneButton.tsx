"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ErrorText } from "@/components/ui";

export function ProjectDoneButton({
  projectId,
  action,
}: {
  projectId: string;
  action: "completeProject" | "reopenProject";
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const complete = action === "completeProject";

  async function run() {
    if (complete && !window.confirm("Завершить проект? Он исчезнет из Пайплайна, Доски и «Моих задач». Задачи не изменятся. Будет создан PDF-отчёт по участникам.")) return;
    setBusy(true);
    setError("");
    const res = await fetch("/api/prod/pipeline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, projectId }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) setError(data.error || "Ошибка");
    else {
      if (data.reportWarning) window.alert(data.reportWarning);
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button disabled={busy} variant={complete ? "gold" : "primary"} onClick={run}>
        {complete ? "Завершить проект" : "Вернуть в работу"}
      </Button>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

export function ProjectReportButton({ projectId, hasReport, regenerate }: { projectId: string; hasReport: boolean; regenerate: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = `/api/prod/pipeline/report?projectId=${encodeURIComponent(projectId)}`;
  async function run() {
    setError("");
    if (regenerate) {
      setBusy(true);
      const res = await fetch("/api/prod/pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "generateProjectReport", projectId }),
      });
      const data = await res.json().catch(() => ({}));
      setBusy(false);
      if (!res.ok) return setError(data.error || "Ошибка");
    }
    window.location.href = url;
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <Button disabled={busy} variant="primary" onClick={run}>
        {busy ? "Формируется…" : hasReport || !regenerate ? "Скачать отчёт" : "Сформировать и скачать"}
      </Button>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
