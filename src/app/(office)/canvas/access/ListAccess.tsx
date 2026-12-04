"use client";

/** Список холстов: бейдж доступа (замок / отдел / «виден всем»), моя роль, «Ответственный», избранное. */
import { useState } from "react";
import { Building2, Lock, Star, Users } from "lucide-react";
import type { CanvasFileDto } from "@/lib/canvas";
import { api } from "./client";
import "./access.css";

const ROLE: Record<string, string> = { owner: "Владелец", editor: "Редактор", commenter: "Комментатор", viewer: "Просмотр" };

export function ListAccess({ f }: { f: CanvasFileDto }) {
  const [fav, setFav] = useState(f.favorite);
  return (
    <div className="cva-row cv-acc" data-testid="list-access">
      {f.visibility === "private" ? (
        <span className="cva-badge" data-testid="badge-private" title="Видят только владелец и участники">
          <Lock className="i" style={{ width: 12, height: 12 }} /> Приватный
        </span>
      ) : f.visibility === "department" ? (
        <span className="cva-badge accent" data-testid="badge-department">
          <Building2 className="i" style={{ width: 12, height: 12 }} /> {f.departmentName ? `Отдел «${f.departmentName}»` : "Отдел"}
        </span>
      ) : (
        <span className="cva-badge warn" data-testid="badge-crm" title="Режим совместимости: виден всем с доступом к разделу. Владелец может сделать приватным в «Поделиться».">
          <Users className="i" style={{ width: 12, height: 12 }} /> Виден всем
        </span>
      )}
      {f.myRole ? <span className="faint" style={{ fontSize: 12 }}>{ROLE[f.myRole]}</span> : null}
      {f.responsibleName ? <span className="faint" style={{ fontSize: 12 }}>· Ответственный: {f.responsibleName}</span> : null}
      <button
        type="button"
        className="cva-star"
        style={{ marginLeft: "auto" }}
        aria-pressed={fav}
        aria-label={fav ? "Убрать из избранного" : "В избранное"}
        title={fav ? "Убрать из избранного" : "В избранное"}
        onClick={async () => {
          const next = !fav;
          setFav(next);
          await api(`/api/canvas/${f.id}/favorite`, { method: next ? "PUT" : "DELETE" }).catch(() => setFav(!next));
        }}
        data-testid="list-favorite"
      >
        <Star className="i" style={{ width: 16, height: 16 }} fill={fav ? "currentColor" : "none"} />
      </button>
    </div>
  );
}

/** Выбор при создании: «Только я» (по умолчанию) / «Мой отдел» (просмотр). */
export function NewVisibility({ value, onChange, departmentName }: { value: "private" | "department"; onChange: (v: "private" | "department") => void; departmentName: string | null }) {
  return (
    <select
      className="cv-input text-[color:var(--cv-text)]"
      value={value}
      onChange={(e) => onChange(e.target.value as "private" | "department")}
      aria-label="Кто видит"
      data-testid="canvas-create-visibility"
    >
      <option value="private">Кто видит: только я и приглашённые</option>
      <option value="department" disabled={!departmentName}>
        {departmentName ? `Кто видит: мой отдел «${departmentName}» (просмотр)` : "Мой отдел — отдел не указан"}
      </option>
    </select>
  );
}
