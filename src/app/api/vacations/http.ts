import { NextResponse } from "next/server";
import { VacationError } from "@/lib/vacation/service";

export function vacationJson(e: unknown) {
  if (e instanceof VacationError) return NextResponse.json({ error: e.message, ...e.extra }, { status: e.status });
  console.error(e);
  return NextResponse.json({ error: "Не удалось сохранить график" }, { status: 500 });
}
