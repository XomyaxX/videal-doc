import { fmtRu } from "./dates";
import type { Notice123Doc } from "./notice-123";
import { packDocx, wText } from "./docx-zip";

export async function notice123Docx(doc: Notice123Doc): Promise<Buffer> {
  const issued = fmtRu(doc.issuedYmd);
  const body = [
    wText(doc.orgName, { bold: true, size: 28, align: "center" }),
    wText("Уведомление о начале ежегодного отпуска", { bold: true, size: 32, align: "center" }),
    wText(`№ ${doc.docNumber} от ${issued}`, { align: "center", after: 240 }),
    wText(`${doc.employeeName}${doc.position ? `, ${doc.position}` : ""}`, { after: 120 }),
    wText(
      `В соответствии со статьёй 123 Трудового кодекса Российской Федерации уведомляем Вас о том, что согласно утверждённому графику отпусков на ${doc.year} год («${doc.scheduleTitle}») Вам предоставляется ежегодный оплачиваемый отпуск с ${fmtRu(doc.startYmd)} по ${fmtRu(doc.endYmd)} продолжительностью ${doc.vacationDays} календарных дней.`,
      { after: 240 },
    ),
    wText("Уведомление вручается под подпись не позднее чем за две недели до начала отпуска.", { after: 400 }),
    wText("С уведомлением ознакомлен(а)    _________________ /                    /    дата __________", { after: 80 }),
    wText("(подпись)                                      (ФИО)", { size: 16, align: "center" }),
  ].join("");
  return packDocx(body);
}
