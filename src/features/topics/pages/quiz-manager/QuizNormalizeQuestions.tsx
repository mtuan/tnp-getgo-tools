import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { BrushCleaning } from "lucide-react";
import type { AppSettings, ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import * as ui from "../../../../shared/ui";
import { normalizeQuestionWithDynamic } from "../../../quiz-editor/domain/normalize-question-with-dynamic";
import { withQuestionStatus } from "../../../quiz-editor/domain/question-status";
import { contentValuesEqual } from "../../../quiz-editor/domain/question-comparison";

type GetTarget = () => boolean;
export type NormalizedQuestionChange = {
  before: ContestQuizQuestionRecord;
  after: ContestQuizQuestionRecord;
};
export type SaveNormalizedQuestions = (changes: NormalizedQuestionChange[]) => Promise<{
  saved: ContestQuizQuestionRecord[];
  failed: string[];
  backupPath: string;
}>;

function createTargets() {
  const targets = new Map<string, GetTarget>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(listener => listener());
  return {
    hasOpenEdits: (number: string) => targets.get(number)?.(),
    count: () => targets.size,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    register(number: string, target: GetTarget) {
      targets.set(number, target);
      notify();
      return () => {
        targets.delete(number);
        notify();
      };
    },
  };
}

export type QuizNormalizationTargets = ReturnType<typeof createTargets>;

export function QuizNormalizationScope({ children }: {
  children(targets: QuizNormalizationTargets): ReactNode;
}) {
  const [targets] = useState(createTargets);
  return children(targets);
}

// Protect open inline edits from being overwritten by a bulk save.
export function useQuizNormalizationTarget(targets: QuizNormalizationTargets | undefined, number: string, getTarget: GetTarget) {
  const current = useRef(getTarget);
  useLayoutEffect(() => { current.current = getTarget; });
  useLayoutEffect(() => targets?.register(number, () => current.current()), [targets, number]);
}

export function QuizNormalizeQuestions({ targets, locale, questions, sharedCode, disabled, saveMany }: {
  targets: QuizNormalizationTargets;
  locale: AppSettings["locale"];
  questions: ContestQuizQuestionRecord[];
  saveMany: SaveNormalizedQuestions;
  sharedCode: string;
  disabled: boolean;
}) {
  const ready = useSyncExternalStore(targets.subscribe, targets.count) === questions.length;
  const copy = (locale === "vi" ? vi : en).quizNormalize;
  const toast = ui.useToast();
  const trigger = useRef<HTMLButtonElement>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const close = () => {
    setConfirmOpen(false);
    window.requestAnimationFrame(() => trigger.current?.focus());
  };

  const run = async () => {
    if (busy || disabled || !ready) return;
    setBusy(true);
    const changes: NormalizedQuestionChange[] = [];
    const review: string[] = [];
    const openEdits: string[] = [];
    try {
      for (const before of questions) {
        const number = String(before.question_no);
        try {
          const result = await normalizeQuestionWithDynamic(before, sharedCode);
          if (result.dynamicNeedsReview) review.push(number);
          if (contentValuesEqual(before, result.draft)) continue;
          const after = withQuestionStatus({ ...result.draft, reviewStages: { static: false, dynamic: false } }, "pending");
          changes.push({ before, after });
        } catch (error) {
          console.warn("Unable to normalize question", number, error);
          review.push(number);
        }
      }
      const readyToSave = changes.filter(({ before }) => {
        const number = String(before.question_no);
        if (!targets.hasOpenEdits(number)) return true;
        openEdits.push(number);
        return false;
      });
      const result = readyToSave.length ? await saveMany(readyToSave) : undefined;
      const changed = result?.saved.length ?? 0;
      const failed = result?.failed ?? [];
      toast.show({
        title: changed ? copy.ready.replace("{count}", String(changed))
          : failed.length ? copy.failed : review.length || openEdits.length ? copy.incomplete : copy.noChanges,
        description: [
          changed ? copy.reviewReset : "",
          review.length ? copy.reviewQuestions.replace("{numbers}", review.join(", ")) : "",
          openEdits.length ? copy.openEdits.replace("{numbers}", openEdits.join(", ")) : "",
          failed.length ? copy.failedQuestions.replace("{numbers}", failed.join(", ")) : "",
        ].filter(Boolean).join(" "),
        ...(failed.length ? { variant: "error" as const } : {}),
      });
    } catch (error) {
      console.error("Unable to save normalized questions", error);
      toast.show({ title: copy.failed, description: copy.retry, variant: "error" });
    } finally {
      setBusy(false);
      close();
    }
  };

  return <>
    <ui.Button ref={trigger} variant="icon" color="primary" icon={<BrushCleaning size={16} />}
      aria-label={copy.action} title={copy.action} disabled={disabled || busy || !ready} onClick={() => setConfirmOpen(true)} />
    {confirmOpen && <ui.DialogFrame presentation="modal" title={copy.confirmTitle}
      description={copy.confirmDescription.replace("{count}", String(questions.length))}
      busy={busy} error={null} submitDisabled={disabled || !ready}
      onClose={close} onSubmit={() => void run()} processingLabel={copy.processing}
      footer={<>
        <ui.Button variant="outline" autoFocus disabled={busy} onClick={close}>{copy.cancel}</ui.Button>
        <ui.Button type="submit" variant="solid" icon={<BrushCleaning size={16} />}
          loading={busy} disabled={disabled || !ready}>{copy.confirm}</ui.Button>
      </>}>
      {null}
    </ui.DialogFrame>}
  </>;
}
