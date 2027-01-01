import { createContext, useCallback, useContext, useState } from "react";
import { inputAnswerText, localizedInputText, type IQuizInputOption } from "@tnp/getgo-logics/domain";
import { readPreference, writePreference } from "../../../shared/ui/preferences";
import { PreviewValue } from "../../../shared/ui/QuestionPreview";

export type QuestionTestLanguage = "en" | "vi" | "both";
const preferenceKey = "question-test-language";

/** The language a tested question shows in, as a student can choose in the GetGo app. */
export const QuestionTestLanguageContext = createContext<QuestionTestLanguage>("both");

/** The language of the test window; the last one chosen is kept for the next question. A question with one language has no choice. */
export function useQuestionTestLanguage(supported: ReadonlyArray<"en" | "vi">): [QuestionTestLanguage, (next: string) => void] {
  const [chosen, setChosen] = useState<QuestionTestLanguage>(() => {
    const saved = readPreference<unknown>(preferenceKey, "both");
    return saved === "en" || saved === "vi" ? saved : "both";
  });
  const choose = useCallback((next: string) => {
    writePreference(preferenceKey, next);
    setChosen(next as QuestionTestLanguage);
  }, []);
  return [supported.length === 1 ? supported[0]! : chosen, choose];
}

/** A label or item in the chosen language. With both, the Vietnamese one follows in italics, as in the question's text. */
export function LocalizedTestText({ en, vi, manifestPath, alt = "" }: { en?: string; vi?: string; manifestPath: string; alt?: string }) {
  const language = useContext(QuestionTestLanguageContext);
  const first = localizedInputText(en, vi, language === "vi" ? "vi" : "en");
  const second = language === "both" ? localizedInputText(en, vi, "vi") : first;
  // Each text is a box of its own, because a preview text is a block: without it the parts would stand on separate lines.
  const text = (value: string) => <span className="question-preview-answer-text"><PreviewValue manifestPath={manifestPath} value={value} alt={alt} /></span>;
  return <span>{text(first)}{second !== first && <span className="question-test-second-language"> / {text(second)}</span>}</span>;
}

/** An option to pick, in the same way. */
export function LocalizedTestOption({ value, options, manifestPath }: { value: string; options: IQuizInputOption[] | undefined; manifestPath: string }) {
  return <LocalizedTestText en={inputAnswerText(value, options, "en")} vi={inputAnswerText(value, options, "vi")} manifestPath={manifestPath} alt={value} />;
}
