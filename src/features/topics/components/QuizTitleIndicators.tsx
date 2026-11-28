import type { AppSettings } from "../../../shared/domain/models";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { StatusBadge } from "../../../shared/ui/StatusBadge";
import { AiGeneratedIndicator } from "./AiGeneratedIndicator";

export function QuizTitleIndicators({
  aiGenerated,
  deprecated,
  locale,
}: {
  aiGenerated: boolean;
  deprecated?: boolean;
  locale: AppSettings["locale"];
}) {
  const copy = (locale === "vi" ? vi : en).quizState;
  return (
    <>
      {aiGenerated && <AiGeneratedIndicator locale={locale} kind="quiz" />}
      {deprecated && <StatusBadge tone="warning">{copy.deprecated}</StatusBadge>}
    </>
  );
}
