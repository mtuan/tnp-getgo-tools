import { useState } from "react";
import { FilePlus2 } from "lucide-react";
import type { QuizSummary } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

export function PdfReimportAction({ locale, quiz, onDeprecated }: {
  locale: "en" | "vi"; quiz: QuizSummary; onDeprecated(): void;
}) {
  const copy = (locale === "vi" ? vi : en).pdfReimport;
  const [busy, setBusy] = useState(false);
  const toast = ui.useToast();
  async function start() {
    setBusy(true);
    try {
      await window.getgo.startDynamicQuestionAiJob({
        operation: "pdf-reimport", manifestPath: quiz.manifestPath,
        route: `/v2/topics/content/${quiz.contest}/quizzes/${quiz.id}`,
        question: { question_no: "" }, context: { title: quiz.title }, instructions: "",
      });
      onDeprecated();
      toast.show({ title: copy.queuedAndDeprecated, job: true });
    } catch {
      toast.show({ title: copy.failed, variant: "error" });
    } finally {
      setBusy(false);
    }
  }
  return <ui.Button variant="icon" color="primary" icon={<FilePlus2 />}
    aria-label={copy.action} title={copy.action} loading={busy} onClick={() => void start()} />;
}
