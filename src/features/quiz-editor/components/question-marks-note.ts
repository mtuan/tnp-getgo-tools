import { isMarkedQuestion, questionPoints } from "@tnp/getgo-logics/domain";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

/** " (4 điểm)", or that a drawing is not graded, for after a question's number as in the GetGo app; empty when the question states no marks. */
export function questionMarksNote(question: { marks?: unknown; category?: unknown; answer?: unknown }, locale: "en" | "vi"): string {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  // Only drawing questions are not graded.
  if (!isMarkedQuestion({ answerType: (question.answer as { type?: string } | undefined)?.type })) return ` (${copy.drawingNotGraded})`;
  const points = questionPoints({
    id: "",
    marks: typeof question.marks === "number" ? question.marks : undefined,
    category: typeof question.category === "string" ? question.category : undefined,
  });
  if (points === undefined) return "";
  return ` (${(points === 1 ? copy.questionMark : copy.questionMarks).replace("{count}", String(points))})`;
}
