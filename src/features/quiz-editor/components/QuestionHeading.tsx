import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { questionMarksNote } from "./question-marks-note";

/** "Câu hỏi 7 (4 điểm)": the heading of a question, with its marks in normal weight as in the GetGo app. */
export function QuestionHeading({ number, question, locale }: {
  number: number | string; question: Parameters<typeof questionMarksNote>[0]; locale: "en" | "vi";
}) {
  const marks = questionMarksNote(question, locale);
  return <>{(locale === "vi" ? vi : en).quizCompare.questionLabel.replace("{number}", String(number))}{marks && <span className="question-marks-note">{marks}</span>}</>;
}
