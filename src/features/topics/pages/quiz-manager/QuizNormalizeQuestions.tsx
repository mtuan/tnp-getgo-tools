import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { BookOpenText, BrushCleaning, FileUp, Languages, ScanLine, ScanSearch, Sigma, Sparkles, SquareSplitHorizontal, Wrench } from "lucide-react";
import type { AppSettings, ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import * as ui from "../../../../shared/ui";
import type { QuestionNormalization } from "../../../quiz-editor/domain/normalize-question";
import { QuizNormalizationDialog } from "./QuizNormalizationDialog";
import { QuizExamSplitDialog } from "./QuizExamSplitDialog";
import type { QuizExamSplitResult } from "../../domain/quiz-exam-split";
import { normalizeQuestionWithDynamic } from "../../../quiz-editor/domain/normalize-question-with-dynamic";
import { withQuestionStatus } from "../../../quiz-editor/domain/question-status";
import { contentValuesEqual } from "../../../quiz-editor/domain/question-comparison";
import { repairInvalidImageReferences } from "../../../quiz-editor/domain/invalid-image-references";
import { resolveSourceImageMarkers } from "../../../quiz-editor/domain/source-image-markers";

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

export function QuizNormalizeQuestions({ targets, locale, questions, sharedCode, disabled, saveMany, reviewTab, queueArtwork, queueConvertLatex, queueConvertDynamic, queueFixContexts, queueFixSymbols, queueFillMissing, listAssets, splitExams }: {
  targets: QuizNormalizationTargets;
  locale: AppSettings["locale"];
  questions: ContestQuizQuestionRecord[];
  saveMany: SaveNormalizedQuestions;
  reviewTab: "static" | "dynamic";
  sharedCode: string;
  disabled: boolean;
  queueArtwork?: (mode: "remap" | "reextract" | "reimport" | "ai") => Promise<void>;
  /** Queues the Convert LaTeX job for every question of this quiz; undefined until Tools restarts with that job. */
  queueConvertLatex?: () => Promise<void>;
  queueConvertDynamic?: () => Promise<void>;
  /** Queues the job that corrects this quiz's context questions from its source. */
  queueFixContexts?: () => Promise<void>;
  /** Queues the job that corrects wrong letters, signs and formulas from the PDF pages. */
  queueFixSymbols?: () => Promise<void>;
  /** Queues the job that translates the language the PDF did not print, then fills missing answers and explanations. */
  queueFillMissing?: () => Promise<void>;
  /** File names under the quiz's assets folder, as used after `asset:`. */
  listAssets?: () => Promise<string[]>;
  /** Splits a quiz holding several exams (numbering restarts) into one quiz per exam; offered when repeats exist. */
  splitExams?: { manifestPath: string; done(result: QuizExamSplitResult): void };
}) {
  const registered = useSyncExternalStore(targets.subscribe, targets.count);
  const ready = reviewTab === "dynamic" || registered === questions.length;
  const copy = (locale === "vi" ? vi : en).quizNormalize;
  const toast = ui.useToast();
  const [busy, setBusy] = useState(false);
  const [queuing, setQueuing] = useState(false);
  const [open, setOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const run = async (rules: QuestionNormalization) => {
    if (busy || queuing || disabled || !ready) return false;
    setBusy(true);
    const changes: NormalizedQuestionChange[] = [];
    const review: string[] = [];
    const openEdits: string[] = [];
    const images = { rewritten: 0, removed: 0 };
    try {
      const assets = rules.invalidImages || rules.sourceImageMarkers ? await listAssets?.() ?? [] : [];
      for (const before of questions) {
        const number = String(before.question_no);
        try {
          const repaired = rules.invalidImages ? repairInvalidImageReferences(before, assets) : undefined;
          const markers = rules.sourceImageMarkers ? resolveSourceImageMarkers(repaired?.draft ?? before, assets) : undefined;
          if (markers?.unresolved.length) review.push(number);
          const result = await normalizeQuestionWithDynamic(markers?.draft ?? repaired?.draft ?? before, sharedCode, rules);
          if (result.dynamicNeedsReview) review.push(number);
          if (contentValuesEqual(before, result.draft)) continue;
          images.rewritten += repaired?.rewritten ?? 0;
          images.removed += repaired?.removed ?? 0;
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
          changed && images.rewritten + images.removed ? copy.imagesRepaired
            .replace("{rewritten}", String(images.rewritten)).replace("{removed}", String(images.removed)) : "",
          review.length ? copy.reviewQuestions.replace("{numbers}", review.join(", ")) : "",
          openEdits.length ? copy.openEdits.replace("{numbers}", openEdits.join(", ")) : "",
          failed.length ? copy.failedQuestions.replace("{numbers}", failed.join(", ")) : "",
        ].filter(Boolean).join(" "),
        ...(failed.length ? { variant: "error" as const } : {}),
      });
      return failed.length === 0;
    } catch (error) {
      console.error("Unable to save normalized questions", error);
      toast.show({ title: copy.failed, description: copy.retry, variant: "error" });
      return false;
    } finally {
      setBusy(false);
    }
  };

  async function queueImageRepair(mode: "remap" | "reextract" | "reimport" | "ai") {
    if (!queueArtwork || disabled || busy || queuing || !ready) return false;
    setQueuing(true);
    try {
      await queueArtwork(mode);
      toast.show({ title: mode === "reimport" ? copy.reimportQueued : mode === "remap" ? copy.remapQueued : copy.artworkQueued, job: true });
      return true;
    } catch (cause) {
      console.error("Unable to queue PDF image repair", cause);
      toast.show({ title: mode === "reimport" ? copy.reimportFailed : copy.artworkFailed, variant: "error" });
      return false;
    } finally {
      setQueuing(false);
    }
  }

  async function queueFill() {
    if (!queueFillMissing || disabled || busy || queuing || !ready) return;
    setQueuing(true);
    try {
      await queueFillMissing();
      toast.show({ title: copy.fillMissing.queued, job: true });
    } catch (cause) {
      console.error("Unable to queue missing content fill", cause);
      toast.show({ title: copy.fillMissing.failed, variant: "error" });
    } finally {
      setQueuing(false);
    }
  }

  async function queueLatex() {
    if (!queueConvertLatex || disabled || busy || queuing || !ready) return;
    setQueuing(true);
    try {
      await queueConvertLatex();
      toast.show({ title: copy.convertLatexQueued, job: true });
    } catch (cause) {
      console.error("Unable to queue LaTeX conversion", cause);
      toast.show({ title: copy.convertLatexFailed, variant: "error" });
    } finally {
      setQueuing(false);
    }
  }

  async function queueDynamic() {
    if (!queueConvertDynamic || disabled || busy || queuing || !ready) return;
    setQueuing(true);
    try {
      await queueConvertDynamic();
      toast.show({ title: copy.convertDynamicQueued, job: true });
    } catch (cause) {
      console.error("Unable to queue dynamic conversion", cause);
      toast.show({ title: copy.convertDynamicFailed, variant: "error" });
    } finally {
      setQueuing(false);
    }
  }

  async function queueContexts() {
    if (!queueFixContexts || disabled || busy || queuing || !ready) return;
    setQueuing(true);
    try {
      await queueFixContexts();
      toast.show({ title: copy.fixContexts.queued, job: true });
    } catch (cause) {
      console.error("Unable to queue the context question fix", cause);
      toast.show({ title: copy.fixContexts.failed, variant: "error" });
    } finally {
      setQueuing(false);
    }
  }

  async function queueSymbols() {
    if (!queueFixSymbols || disabled || busy || queuing || !ready) return;
    setQueuing(true);
    try {
      await queueFixSymbols();
      toast.show({ title: copy.fixSymbols.queued, job: true });
    } catch (cause) {
      console.error("Unable to queue the symbol fix", cause);
      toast.show({ title: copy.fixSymbols.failed, variant: "error" });
    } finally {
      setQueuing(false);
    }
  }

  return <>
    <ui.ActionMenu compact color="primary" label={copy.fix} triggerIcon={<Wrench size={16} />} menuClassName="quiz-fix-menu"
      // Splitting stays available while editors are still loading: repeated numbers keep some editors from registering.
      disabled={disabled || busy || queuing || (!ready && !splitExams)}
      items={[
        { id: "fix-section", type: "label", label: copy.fixSection },
        { id: "normalize", label: copy.normalize, icon: BrushCleaning, disabled: !ready, onSelect: () => setOpen(true) },
        { id: "ai-separator", type: "separator" },
        { id: "ai-section", type: "label", label: copy.aiSection },
        { id: "reextract-images", label: copy.artworkAction, icon: ScanLine, disabled: !queueArtwork || !ready,
          description: queueArtwork ? copy.artworkHelp : copy.artworkUnavailable,
          onSelect: () => void queueImageRepair("ai") },
        { id: "reimport", label: copy.reimportSource, icon: FileUp, disabled: !queueArtwork || !ready,
          description: queueArtwork ? copy.reimportHelp : copy.artworkUnavailable,
          onSelect: () => void queueImageRepair("reimport") },
        { id: "fix-symbols", label: copy.fixSymbols.action, icon: ScanSearch, disabled: !queueFixSymbols || !ready,
          description: queueFixSymbols ? copy.fixSymbols.help : copy.fixSymbols.unavailable,
          onSelect: () => void queueSymbols() },
        { id: "fill-missing", label: copy.fillMissing.action, icon: Languages, disabled: !queueFillMissing || !ready,
          description: queueFillMissing ? copy.fillMissing.help : copy.artworkUnavailable,
          onSelect: () => void queueFill() },
        { id: "fix-contexts", label: copy.fixContexts.action, icon: BookOpenText, disabled: !queueFixContexts || !ready,
          description: queueFixContexts ? copy.fixContexts.help : copy.fixContexts.unavailable,
          onSelect: () => void queueContexts() },
        { id: "convert-latex", label: copy.convertLatex, icon: Sigma, disabled: !queueConvertLatex || !ready,
          description: queueConvertLatex ? copy.convertLatexHelp : copy.convertLatexUnavailable,
          onSelect: () => void queueLatex() },
        { id: "convert-dynamic", label: copy.convertDynamic, icon: Sparkles, disabled: !queueConvertDynamic || !ready,
          description: queueConvertDynamic ? copy.convertDynamicHelp : copy.convertDynamicUnavailable,
          onSelect: () => void queueDynamic() },
        ...(splitExams ? [{ id: "split-exams", label: copy.splitExams.action, icon: SquareSplitHorizontal,
          description: copy.splitExams.help, onSelect: () => setSplitOpen(true) }] : []),
      ]} />
    {splitOpen && splitExams && <QuizExamSplitDialog locale={locale} manifestPath={splitExams.manifestPath}
      close={() => setSplitOpen(false)} done={result => { setSplitOpen(false); splitExams.done(result); }} />}
    {open && <QuizNormalizationDialog locale={locale} count={questions.length} disabled={disabled || !ready}
      close={() => setOpen(false)} normalize={run} queueArtwork={queueArtwork ? () => queueImageRepair("reextract") : undefined} />}
  </>;
}
