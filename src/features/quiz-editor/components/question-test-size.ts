import { createContext, useCallback, useEffect, useState } from "react";
import { readPreference, writePreference } from "../../../shared/ui/preferences";

export type QuestionTestSize = "normal" | "phone";
const preferenceKey = "question-test-size";

/** Whether the tested question shows at phone size, for parts that differ there by more than their CSS. */
export const QuestionTestPhoneContext = createContext(false);

/** The size of the test window; the last one chosen is kept for the next question. */
export function useQuestionTestSize(): [QuestionTestSize, () => void] {
  const [size, setSize] = useState<QuestionTestSize>(() => readPreference<unknown>(preferenceKey, "normal") === "phone" ? "phone" : "normal");
  // Loaded before the phone size needs it, so the options are measured with the app's letters.
  useEffect(() => {
    for (const weight of [400, 500, 600, 700]) void document.fonts?.load(`${weight} 16px Nunito`, "Aạă1").catch(() => undefined);
  }, []);
  const toggle = useCallback(() => {
    const next = size === "phone" ? "normal" : "phone";
    writePreference(preferenceKey, next);
    setSize(next);
  }, [size]);
  return [size, toggle];
}
