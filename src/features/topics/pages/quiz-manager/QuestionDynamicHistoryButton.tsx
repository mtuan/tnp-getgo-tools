import { useState } from "react";
import { FileClock } from "lucide-react";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { AiHistoryDrawer } from "../../../quiz-editor/components/AiHistoryDrawer";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

export function QuestionDynamicHistoryButton({ record, locale }: {
  record: ContestQuizQuestionRecord; locale: "en" | "vi";
}) {
  const [open, setOpen] = useState(false);
  const label = (locale === "vi" ? vi : en).quizCompare.dynamicChangeHistory;
  return <>
    <ui.Button variant="icon" icon={<FileClock size={16} />} title={label} aria-label={label}
      disabled={!record.aiResponse && !record.aiFixHistory?.length} onClick={() => setOpen(true)} />
    {open && <AiHistoryDrawer record={record} onClose={() => setOpen(false)} />}
  </>;
}
