/** Права на шрифты организации. Чистые функции, без БД. */

export type FontActor = { id: string; superadmin: boolean };

export function canSeeFont(opts: { canView: boolean; superadmin: boolean }): boolean {
  return opts.canView || opts.superadmin;
}

/** Редактор холста или суперадмин. Зритель и комментатор — нет. */
export function canUploadFont(opts: { canEdit: boolean; superadmin: boolean }): boolean {
  return opts.canEdit || opts.superadmin;
}

/** Загрузивший (не пустой id) или суперадмин. Чужой редактор — нет. */
export function canDeleteFont(actor: FontActor, uploadedById: string): boolean {
  if (actor.superadmin) return true;
  return uploadedById !== "" && uploadedById === actor.id;
}
