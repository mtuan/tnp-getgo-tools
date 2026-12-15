import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Check, CheckCircle2, ExternalLink, FileText, RefreshCw, Zap } from "lucide-react";
import type { AppSettings, ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { formatAuthoringChoice, questionService, type RuntimeQuestion } from "../../../quiz-editor/components/question-service";
import { differenceLabel, QuestionDifferenceLegend, QuestionDifferencesList } from "../../../quiz-editor/components/QuestionMatchDetailsDialog";
import type { QuestionContentDifference } from "../../../quiz-editor/domain/question-comparison";
import { questionHasDynamicParams } from "../../../quiz-editor/domain/question-dynamics";
import { originStaticDifferences } from "../../../quiz-editor/domain/static-dynamic-origin";
import { acceptDynamicField, acceptDynamicOrigin, acceptDynamicOriginForAll, acceptStaticField,
  acceptStaticForDynamicQuestion, acceptStaticForFixedTemplate, acceptStaticForFixedTemplates } from "./origin-mismatch-actions";

let headerTarget: HTMLElement | null = null;
const headerListeners = new Set<() => void>();
const setHeaderTarget = (target: HTMLElement | null) => {
  if (headerTarget === target) return;
  headerTarget = target;
  headerListeners.forEach(listener => listener());
};
const subscribeHeaderTarget = (listener: () => void) => {
  headerListeners.add(listener);
  return () => { headerListeners.delete(listener); };
};

/**
 * App-header slot that the mismatches tab fills with its refresh button and question navigator.
 * @deprecated The quiz Mismatches tab is hidden (see `deprecatedQuizTabs`); kept for a possible restore.
 */
export function OriginMismatchHeaderSlot() {
  return <div className="quiz-question-navigation-actions" ref={setHeaderTarget} />;
}

type AuditItem = {
  record: ContestQuizQuestionRecord;
  origin: RuntimeQuestion;
  staticQuestion: RuntimeQuestion;
  staticParams?: Record<string, unknown>;
  differences: QuestionContentDifference[];
  trulyDynamic: boolean;
};

type Props = {
  locale: AppSettings["locale"];
  manifestPath: string;
  supportedLanguages: Array<"en" | "vi">;
  questions: ContestQuizQuestionRecord[];
  sharedCode: string;
  copy: import("./QuizCompareTab").CompareCopy;
  aiContext: Record<string, unknown>;
  dynamicRoute(record: ContestQuizQuestionRecord): string;
  onSave(record: ContestQuizQuestionRecord): Promise<ContestQuizQuestionRecord>;
  onSaveMany(records: ContestQuizQuestionRecord[]): Promise<ContestQuizQuestionRecord[]>;
  onOpenQuestion(record: ContestQuizQuestionRecord): void;
  notify(title: string, description: string, error?: boolean): void;
};

/**
 * Quiz "Mismatches" tab: compares Static questions against Dynamic ones rendered with original parameters.
 * @deprecated Hidden from the quiz page (see `deprecatedQuizTabs` in quiz-tab-preference.ts). The code is
 * kept so the tab can be restored, but nothing links to it and `?tab=mismatches` falls back to the default tab.
 */
export function QuizOriginMismatchTab({ locale, manifestPath, supportedLanguages, questions, sharedCode, copy, aiContext,
  dynamicRoute, onSave, onSaveMany, onOpenQuestion, notify }: Props) {
  const text = (locale === "vi" ? vi : en).originMismatch;
  const [items, setItems] = useState<AuditItem[]>([]);
  const [errors, setErrors] = useState<Array<{ number: string; message: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState("0");
  const loaded = useRef(false);
  const list = useRef<HTMLDivElement>(null);
  const headerSlot = useSyncExternalStore(subscribeHeaderTarget, () => headerTarget);
  const processing = busy !== null;

  useEffect(() => {
    // Saves update `questions` mid-action; audit once after the action finishes instead.
    if (processing) return;
    let active = true;
    if (!loaded.current) setLoading(true);
    void Promise.all(questions.map(async record => {
      if (!record.advancedDynamic) return { record };
      try {
        const generated = await questionService.generateDynamic(record, true, sharedCode);
        const { question: staticQuestion, params: staticParams } = questionService.loadStatic(record);
        return {
          record,
          origin: generated.question,
          staticQuestion,
          staticParams,
          trulyDynamic: questionHasDynamicParams(record.advancedDynamic),
          differences: originStaticDifferences(generated.question, staticQuestion, formatAuthoringChoice),
        };
      } catch (cause) {
        return { record, error: cause instanceof Error ? cause.message : String(cause) };
      }
    })).then(results => {
      if (!active) return;
      setItems(results.flatMap(result => {
        const differences = "differences" in result ? result.differences : undefined;
        return differences?.length ? [{ record: result.record, origin: result.origin!,
          staticQuestion: result.staticQuestion!, staticParams: result.staticParams, differences, trulyDynamic: result.trulyDynamic! }] : [];
      }));
      setErrors(results.flatMap(result => "error" in result
        ? [{ number: String(result.record.question_no), message: result.error as string }] : []));
    }).finally(() => {
      if (active) {
        loaded.current = true;
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [processing, questions, refresh, sharedCode]);

  const finish = (item: AuditItem, saved: ContestQuizQuestionRecord, message: string) => {
    const number = String(item.record.question_no);
    setItems(current => current.filter(candidate => String(candidate.record.question_no) !== number));
    notify(text.fixedTitle, message.replace("{number}", String(saved.question_no)));
  };

  const chooseDynamic = async (item: AuditItem) => {
    const number = String(item.record.question_no);
    setBusy(`${number}:dynamic`);
    try {
      const saved = await acceptDynamicOrigin({ record: item.record, origin: item.origin,
        trulyDynamic: item.trulyDynamic, save: onSave });
      finish(item, saved, text.dynamicApplied);
    } catch (cause) {
      notify(text.fixFailed, cause instanceof Error ? cause.message : String(cause), true);
    } finally {
      setBusy(null);
    }
  };

  const chooseStatic = async (item: AuditItem) => {
    const number = String(item.record.question_no);
    setBusy(`${number}:static`);
    try {
      const saved = item.trulyDynamic
        ? await acceptStaticForDynamicQuestion({ record: item.record, sharedCode,
            route: dynamicRoute(item.record), context: aiContext, save: onSave })
        : await acceptStaticForFixedTemplate({ record: item.record, sharedCode, save: onSave });
      finish(item, saved, item.trulyDynamic ? text.dynamicFixed : text.dynamicReset);
    } catch (cause) {
      notify(item.trulyDynamic ? text.notConfident : text.fixFailed,
        cause instanceof Error ? cause.message : String(cause), true);
    } finally {
      setBusy(null);
    }
  };

  const applyAll = async (side: "static" | "dynamic") => {
    const targets = side === "static" ? items.filter(item => !item.trulyDynamic) : items;
    if (!targets.length || !window.confirm((side === "static" ? text.confirmAllStatic : text.confirmAllDynamic)
      .replace("{count}", String(targets.length)))) return;
    setBusy(`all:${side}`);
    try {
      const result = side === "static"
        ? await acceptStaticForFixedTemplates({ records: targets.map(item => item.record), sharedCode, saveMany: onSaveMany })
        : { saved: await acceptDynamicOriginForAll({ items: targets, saveMany: onSaveMany }), failures: [] };
      const savedNumbers = new Set(result.saved.map(record => String(record.question_no)));
      setItems(current => current.filter(candidate => !savedNumbers.has(String(candidate.record.question_no))));
      notify(text.bulkTitle, [text.bulkApplied.replace("{applied}", String(result.saved.length))
        .replace("{failed}", String(result.failures.length)), ...result.failures.map(failure =>
        `${text.question.replace("{number}", String(failure.record.question_no))}: ${failure.message}`)].join("\n"),
      result.failures.length > 0);
    } catch (cause) {
      notify(text.fixFailed, cause instanceof Error ? cause.message : String(cause), true);
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <ui.PageLoading label={text.loading} />;
  const selectQuestion = (value: string) => {
    setSelected(value);
    list.current?.querySelector(`.origin-mismatch-question-${value}`)?.scrollIntoView({ block: "start" });
  };
  // Only bulk actions lock the page; single-question and single-field edits show inline button spinners.
  const bulkSide = busy?.startsWith("all:") ? busy.slice(4) : undefined;
  const headerControls = <>
    <ui.ActionMenu compact label={text.applyAll} triggerIcon={<Check size={17} />}
      disabled={Boolean(busy) || items.length === 0} items={[
        { id: "use-all-static", label: text.useAllStatic, icon: FileText, disabled: items.every(item => item.trulyDynamic),
          onSelect: () => void applyAll("static") },
        { id: "use-all-dynamic", label: text.useAllDynamic, icon: Zap, onSelect: () => void applyAll("dynamic") },
      ]} />
    <ui.Button variant="icon" color="neutral" icon={<RefreshCw size={17} />}
      title={text.refresh} aria-label={text.refresh} disabled={Boolean(busy)}
      onClick={() => setRefresh(value => value + 1)} />
    {items.length > 0 && <ui.QuestionNavigator keyboardNavigation
      value={Number(selected) < items.length ? selected : "0"}
      items={items.map((item, index) => ({
        value: String(index),
        label: text.question.replace("{number}", String(item.record.question_no)),
        description: typeof item.record.category === "string" ? item.record.category : undefined,
      }))}
      onValueChange={selectQuestion} />}
  </>;
  const pathLabel = (path: string) => {
    if (path === "category") return text.category;
    if (path === "explanation.en") return text.englishExplanation;
    if (path === "explanation.vi") return text.vietnameseExplanation;
    if (path === "explanation.images") return text.explanationImages;
    return undefined;
  };
  const chooseField = async (item: AuditItem, path: string, side: "static" | "dynamic") => {
    const number = String(item.record.question_no);
    setBusy(`${number}:${side}:${path}`);
    try {
      await (side === "static"
        ? acceptStaticField({ record: item.record, origin: item.origin, path, sharedCode, save: onSave })
        : acceptDynamicField({ record: item.record, origin: item.origin, path, trulyDynamic: item.trulyDynamic, save: onSave }));
      notify(text.fixedTitle, text.fieldApplied.replace("{number}", number)
        .replace("{field}", pathLabel(path) ?? differenceLabel(path, copy)));
    } catch (cause) {
      notify(text.fixFailed, cause instanceof Error ? cause.message : String(cause), true);
    } finally {
      setBusy(null);
    }
  };
  const overlays = <>
    {headerSlot && createPortal(headerControls, headerSlot)}
    <ui.ProcessingOverlay open={Boolean(bulkSide)} title={text.processing}
      description={bulkSide === "static" ? text.useAllStatic : text.useAllDynamic} showElapsed />
  </>;
  if (!items.length && !errors.length) return <>
    {overlays}
    <ui.EmptyState icon={<CheckCircle2 />} title={text.empty} description={text.emptyDescription} />
  </>;
  return <div className="origin-mismatch-tab">
    <header className="origin-mismatch-header">
      <div><h2>{text.title}</h2><p>{text.summary
        .replace("{mismatches}", String(items.length)).replace("{errors}", String(errors.length))}</p></div>
    </header>
    {overlays}
    {items.length > 0 && <QuestionDifferenceLegend copy={copy} />}
    {errors.length > 0 && <div className="origin-mismatch-errors">
      {errors.map(error => <ui.ErrorFrame key={error.number}
        message={`${text.question.replace("{number}", error.number)}: ${error.message}`} />)}
    </div>}
    {items.length > 0 && <div className="origin-mismatch-list" ref={list}>
          {items.map((item, index) => {
            const number = String(item.record.question_no);
            const route = dynamicRoute(item.record);
            return <ui.AccordionSection key={number} className={`origin-mismatch-question origin-mismatch-question-${index}`}
              variant="panel" expanded preferenceKey={`origin-mismatch:${route}`}
              title={<span className="origin-mismatch-question-title">
                {text.question.replace("{number}", number)}
                {item.trulyDynamic && <Zap size={16} aria-label={text.trulyDynamic} />}
              </span>}
              description={text.differenceCount.replace("{count}", String(item.differences.length))}
              actionsAlwaysVisible
              actions={<>
                <ui.Button variant="icon" color="neutral" icon={<ExternalLink size={17} />}
                  title={text.openQuestion} aria-label={text.openQuestion}
                  disabled={Boolean(busy)} onClick={() => onOpenQuestion(item.record)} />
                <ui.Button title={text.useStatic} aria-label={text.useStatic}
                  loading={busy === `${number}:static`} disabled={Boolean(busy) || item.trulyDynamic}
                  onClick={() => void chooseStatic(item)}>{copy.comparisonStaticValue}</ui.Button>
                <ui.Button title={text.useDynamic} aria-label={text.useDynamic}
                  loading={busy === `${number}:dynamic`} disabled={Boolean(busy)}
                  onClick={() => void chooseDynamic(item)}>{copy.comparisonDynamicValue}</ui.Button>
              </>}
            >
              <div className="origin-mismatch-question-body">
                <div className="origin-mismatch-question-preview">
                  <ui.QuestionReviewPreview question={{ ...item.staticQuestion, explanation: undefined }} params={item.staticParams}
                    manifestPath={manifestPath} supportedLanguages={supportedLanguages} locale={locale} />
                </div>
                <QuestionDifferencesList differences={item.differences} copy={copy}
                  pathLabel={pathLabel} showLegend={false} staticFirst showSideLabels={false} renderMarkdown
                  renderAssetImage={(reference, alt) => <ui.PreviewAsset manifestPath={manifestPath} value={reference} alt={alt} inline />}
                  sideAction={(difference, side) => <ui.Button variant="icon" color="neutral" icon={<Check size={16} />}
                    title={side === "static" ? text.useStatic : text.useDynamic}
                    aria-label={side === "static" ? text.useStatic : text.useDynamic}
                    loading={busy === `${number}:${side}:${difference.path}`}
                    disabled={Boolean(busy) || (side === "static" && item.trulyDynamic)}
                    onClick={() => void chooseField(item, difference.path, side)} />} />
              </div>
            </ui.AccordionSection>;
          })}
        </div>}
  </div>;
}
