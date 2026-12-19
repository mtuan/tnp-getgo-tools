import { useEffect, useState } from "react";
import type { QuizExamSplitPlan, QuizExamSplitResult } from "../../domain/quiz-exam-split";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import * as ui from "../../../../shared/ui";

/** Shows where the exams of a multi-exam quiz start, then splits it into one quiz per exam. */
export function QuizExamSplitDialog({ locale, manifestPath, close, done }: {
  locale: "en" | "vi";
  manifestPath: string;
  close(): void;
  done(result: QuizExamSplitResult): void;
}) {
  const copy = (locale === "vi" ? vi : en).quizNormalize.splitExams;
  const [plan, setPlan] = useState<QuizExamSplitPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    window.getgo.planQuizExamSplit(manifestPath).then(result => { if (active) setPlan(result); },
      reason => { if (active) setError(reason instanceof Error ? reason.message : copy.failed); });
    return () => { active = false; };
  }, [manifestPath, copy.failed]);

  const submit = async () => {
    if (busy || !plan?.exams.length) return;
    setBusy(true);
    setError(null);
    try {
      done(await window.getgo.splitQuizByExam(manifestPath));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : copy.failed);
      setBusy(false);
    }
  };

  const rows = plan?.exams ?? [];
  return <ui.DialogFrame presentation="modal" title={copy.title}
    description={plan?.exams.length ? copy.description.replace("{count}", String(plan.exams.length)) : plan?.reason ?? copy.loading}
    busy={busy} error={error} processingLabel={busy ? copy.processing : undefined}
    cancelLabel={copy.cancel} submitLabel={copy.submit} submitDisabled={!rows.length}
    onClose={close} onSubmit={() => void submit()}>
    {rows.length > 0 && <ui.DataTable embedded ariaLabel={copy.title} rows={rows} rowKey={row => row.quizId} columns={[
      { key: "title", title: copy.quiz, render: row => <strong>{row.title}</strong> },
      { key: "pages", title: copy.pages, width: 90, render: row => row.pages.length ? row.pages.length > 1 ? `${row.pages[0]}–${row.pages.at(-1)}` : String(row.pages[0]) : "—" },
      { key: "questions", title: copy.questions, width: 100, render: row => row.questionIds.length },
    ]} />}
  </ui.DialogFrame>;
}
