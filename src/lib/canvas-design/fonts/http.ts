import { Prisma } from "@prisma/client";
import { CanvasError, canvasErrorResponse } from "@/lib/canvas";

export function fontErrorResponse(error: unknown) {
  if (error instanceof CanvasError) return canvasErrorResponse(error);
  if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2021" || error.code === "P2022")) {
    return Response.json({ error: "Шрифты организации ещё не подключены" }, { status: 503 });
  }
  return canvasErrorResponse(error);
}
