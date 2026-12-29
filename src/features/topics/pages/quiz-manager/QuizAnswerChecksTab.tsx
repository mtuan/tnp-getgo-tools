import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, ListChecks } from "lucide-react";
import type { AppSettings, ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import { aiCliProviderIds, aiCliProviderLabels, aiCliProviderModels } from "../../../../shared/domain/ai-cli-provider";
import * as ui from "../../../../shared/ui";
import { MathText } from "../../../../shared/ui/MathText";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import type { AnswerCheckEntry } from "../../../ai/domain/answer-checks";
import { answerVersionChoices, comparedVersions, type AnswerVersionChoice } from "../../../ai/domain/answer-version-selection";
import { questionService } from "../../../quiz-editor/components/question-service";
import { answerCheckNavigationItems, nextPendingAnswerCheck } from "./answer-check-navigation";
import { useQuizHeaderSlot } from "./quiz-header-slot";
import { QuizReviewToggle } from "./QuizReviewToggle";

type Copy = typeof en.answerChecks;
type Language = "en" | "vi";
type CheckQuestion = { id: string; record: ContestQuizQuestionRecord; label: string; reviewed: boolean };
type Props = {
  locale: AppSettings["locale"];
  topicId: string;
  quizId: string;
  manifestPath: string;
  supportedLanguages: Language[];
  questions: CheckQuestion[];
  /** The question the route names, or null when it names none. */
  questionIndex: number | null;
  onSelectQuestion(index: number): void;
  /** The chip of the shared context the shown question uses. */
  contextChip: ReactNode;
  onQuestionSaved(): Promise<void>;
  /** Turns the static review status of the shown question on or off, and reports its own errors. */
  onToggleReviewed(record: ContestQuizQuestionRecord): Promise<void>;
  /** Opens the shown question on the Static tab. */
  onOpenQuestion(): void;
};

const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const providerLabel = (model: string) => {
  const provider = aiCliProviderIds.find(id => aiCliProviderModels[id] === model);
  return provider ? aiCliProviderLabels[provider] : model;
};

/** One row of a column. The columns share their rows, so the same part of each version starts at the same height. */
const Row = ({ children }: { children?: ReactNode }) => <ui.PanelBody className="answer-check-row">{children}</ui.PanelBody>;

/** Vietnamese first. */
const inOrder = (languages: Language[]) => (["vi", "en"] as const).filter(language => languages.includes(language));

/** Which explanation languages are open; one nobody touched keeps its default. */
type OpenLanguages = { isOpen(language: Language): boolean; setOpen(language: Language, open: boolean): void };

function QuestionPanel({ question: { record, label }, copy, locale, manifestPath, supportedLanguages, contextChip, reviewing, disabled, onToggleReviewed, onOpen }: {
  question: CheckQuestion; copy: Copy; locale: AppSettings["locale"]; manifestPath: string; supportedLanguages: Language[];
  contextChip: ReactNode; reviewing: boolean; disabled: boolean; onToggleReviewed(advanceToNextPending: boolean): void; onOpen(): void;
}) {
  const reviewCopy = (locale === "vi" ? vi : en).quizCompare;
  const { question, params } = questionService.loadStatic(record);
  return <ui.Panel className="answer-check-panel is-question" title={label}
    meta={<span className="question-preview-actions">
      <QuizReviewToggle reviewed={Boolean(record.reviewStages?.static)} ignoredLabel={record.syncIgnored ? reviewCopy.syncIgnored : undefined}
        pending={reviewing} disabled={disabled} reviewedLabel={reviewCopy.markStaticReviewed} pendingLabel={reviewCopy.markStaticPending}
        onToggle={onToggleReviewed} />
      <ui.Button variant="icon" color="neutral" icon={<ExternalLink size={16} />} title={copy.open} aria-label={copy.open}
        disabled={disabled} onClick={onOpen} />
    </span>}>
    {/* The Static tab's question card, without the explanation: the versions beside it show theirs. */}
    <div className="quiz-review-panel-content">
      {contextChip}
      <ui.QuestionReviewPreview hideExplanation question={question} params={params}
        manifestPath={manifestPath} supportedLanguages={supportedLanguages} locale={locale} />
    </div>
  </ui.Panel>;
}

function VersionPanel({ version, choices, copy, languages, openLanguages, answer, locale, manifestPath, busy, disabled, onPick, onApply }: {
  version: AnswerVersionChoice; choices: AnswerVersionChoice[]; copy: Copy; languages: Language[]; openLanguages: OpenLanguages;
  /** The question's answer field, for the type and unit of the value. */
  answer: Record<string, unknown>; locale: AppSettings["locale"]; manifestPath: string; busy: boolean; disabled: boolean;
  onPick(id: string): void; onApply(): void;
}) {
  const unsolved = version.kind === "check" && !version.answer && !version.problem;
  const name = ({ kind, number }: AnswerVersionChoice) => copy[kind].replace("{number}", String(number));
  const option = (choice: AnswerVersionChoice) => `${name(choice)}${choice.inUse && choice.id !== version.id ? ` · ${copy.inUse}` : ""}`;
  // A choice key has no unit, and an AI often writes the unit in its value.
  const unit = answer.choices || version.answer.trim().endsWith(String(answer.unit ?? "")) ? undefined : answer.unit;
  const { option: changed, blocked } = version;
  const optionText = (text: string) => text.includes("asset:") ? copy.picture : text;
  const caution = blocked ? { type: copy.blockedType, option: copy.blockedOption, values: copy.blockedValues }[blocked]
    : changed && (changed.was ? copy.optionChanged : copy.optionUnknown).replaceAll("{key}", changed.key)
      .replace("{was}", () => optionText(changed.was ?? "")).replace("{now}", () => optionText(changed.now));
  return <ui.Panel className="answer-check-panel"
    title={choices.length > 1 ? <ui.Select className="answer-check-picker" ariaLabel={copy.versionPicker} value={version.id} onValueChange={onPick}
      options={choices.map(choice => ({ value: choice.id, label: option(choice) }))} /> : name(version)}
    meta={version.inUse ? <ui.StatusBadge tone="primary">{copy.inUse}</ui.StatusBadge>
      : version.applicable && <ui.Button loading={busy} disabled={disabled} onClick={onApply}>{copy.use}</ui.Button>}>
    <Row><div className="answer-check-facts">
      {version.outdated && <ui.StatusBadge tone="warning">{copy.outdated}</ui.StatusBadge>}
      {unsolved ? <ui.StatusBadge tone="warning">{copy.unsolved}</ui.StatusBadge>
        : !version.inUse && !version.option && !version.blocked && version.answer && <ui.StatusBadge tone={version.agrees ? "success" : "warning"}>{version.agrees ? copy.agrees : copy.different}</ui.StatusBadge>}
      {version.contradiction && <ui.StatusBadge tone="warning">{copy.contradicted}</ui.StatusBadge>}
      {version.problem && <ui.StatusBadge tone="warning">{copy.blocked}</ui.StatusBadge>}
      {version.outcome === "suggested" && <ui.StatusBadge tone="warning">{copy.suggested}</ui.StatusBadge>}
      {version.outcome === "applied" && <ui.StatusBadge tone="success">{copy.applied}</ui.StatusBadge>}
      {version.outcome === "updated" && <ui.StatusBadge tone="warning">{copy.updated}</ui.StatusBadge>}
      {version.doubt && <ui.StatusBadge tone="warning">{copy.unsure}</ui.StatusBadge>}
      {version.kind === "check" && version.model && version.checkedAt
        && <small>{providerLabel(version.model)} · {new Date(version.checkedAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}</small>}
    </div></Row>
    <Row>{version.answer
      ? <ui.CorrectAnswerPreview math showLabel value={version.answer} unit={unit} answerType={answer.type} manifestPath={manifestPath} label={copy.answer} />
      : <><h4>{copy.answer}</h4>{copy.none}</>}
      {version.written && <small className="answer-check-written"><MathText value={copy.written.replace("{answer}", () => version.written!)} /></small>}</Row>
    {languages.map(language => <Row key={language}>
      <ui.AccordionSection variant="inline" className="question-preview-explanation-disclosure"
        title={`${copy.explanation} · ${language === "vi" ? "Tiếng Việt" : "English"}`}
        expanded={openLanguages.isOpen(language)} onExpandedChange={open => openLanguages.setOpen(language, open)}>
        <ui.ExplanationPreview value={version.explanation[language] || copy.none} manifestPath={manifestPath} />
      </ui.AccordionSection>
    </Row>)}
    <Row>
      {caution && !version.inUse && <><h4>{version.blocked ? copy.blocked : copy.checkOption}</h4><MathText markdown value={caution} /></>}
      {version.contradiction && <><h4>{copy.contradicted}</h4><MathText markdown
        value={copy.contradiction.replace("{stated}", () => version.contradiction!.stated).replace("{picked}", () => version.contradiction!.picked)} /></>}
      {version.problem && <><h4>{copy.blocked}</h4>{copy.problems[version.problem]}</>}
      {version.doubt && <><h4>{copy.unsure}</h4><MathText value={version.doubt} markdown /></>}
      {version.note && <><h4>{copy.note}</h4><MathText value={version.note} markdown /></>}
    </Row>
  </ui.Panel>;
}

/**
 * Quiz "Answer checks" tab: one question at a time, beside two versions of its answer and explanation (the newest check
 * and the one before it, or any others picked), to apply the best one. The question navigator sits in the app header.
 */
export function QuizAnswerChecksTab({ locale, topicId, quizId, manifestPath, supportedLanguages, questions, questionIndex, onSelectQuestion,
  contextChip, onQuestionSaved, onToggleReviewed, onOpenQuestion }: Props) {
  const copy = (locale === "vi" ? vi : en).answerChecks;
  const toast = ui.useToast();
  const headerSlot = useQuizHeaderSlot();
  const [entries, setEntries] = useState<AnswerCheckEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ questionId: string; previous?: string; latest?: string } | null>(null);
  // Shared by both versions and kept from question to question, so the same language is compared side by side.
  const [toggledLanguages, setToggledLanguages] = useState<Partial<Record<Language, boolean>>>({});
  // A save that ends after the tab was left must not move the question shown elsewhere.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    let active = true;
    window.getgo.loadQuizAnswerChecks({ topicId, quizId })
      .then(loaded => { if (active) { setEntries(loaded); setError(null); } })
      .catch(cause => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [topicId, quizId]);
  const byQuestion = new Map(entries?.map(entry => [entry.questionId, entry]));
  const indexes = questions.map((_, index) => index);
  const checked = indexes.filter(index => byQuestion.has(questions[index].id));
  const needsReview = (index: number) => byQuestion.get(questions[index].id)?.needsReview === true;
  const hasSuggestion = (index: number) => byQuestion.get(questions[index].id)?.suggestion === true;
  const firstIndex = checked.find(index => needsReview(index) || hasSuggestion(index)) ?? checked[0];
  // A route without a question opens the first one to review or with a suggestion.
  useEffect(() => {
    if (questionIndex === null && firstIndex !== undefined) onSelectQuestion(firstIndex);
  }, [questionIndex, firstIndex]);
  if (error) return <ui.ErrorFrame message={`${copy.loadFailed}: ${error}`} />;
  if (!entries) return <ui.PageLoading label={copy.loading} />;
  if (!checked.length) return <ui.EmptyState icon={<ListChecks />} title={copy.empty} description={copy.emptyDescription} />;
  const selected = questionIndex ?? firstIndex;
  const question = questions[selected];
  const entry = byQuestion.get(question.id);
  const apply = async ({ questionId, revision }: AnswerCheckEntry, versionId: string) => {
    setBusy(versionId);
    try {
      const saved = await window.getgo.applyAnswerVersion({ topicId, quizId, questionId, versionId, revision });
      setEntries(current => current?.map(item => item.questionId === questionId ? saved : item) ?? null);
      await onQuestionSaved();
    } catch (cause) {
      // The question may have changed since it was opened, so the newest version is shown.
      const loaded = await window.getgo.loadQuizAnswerChecks({ topicId, quizId }).catch(() => undefined);
      if (loaded) setEntries(loaded);
      const changed = loaded && loaded.find(item => item.questionId === questionId)?.revision !== revision;
      toast.show({ title: copy.failed, description: changed ? copy.questionChanged : message(cause), variant: "error" });
      if (changed) await onQuestionSaved().catch(() => undefined);
    } finally {
      setBusy(null);
    }
  };
  const toggleReviewed = async (advanceToNextPending: boolean) => {
    setBusy("review");
    try {
      // A failed save may have found a changed question, so the versions are read again either way.
      const saved = await onToggleReviewed(question.record).then(() => true, () => false);
      const loaded = await window.getgo.loadQuizAnswerChecks({ topicId, quizId });
      setEntries(loaded);
      if (!saved || question.record.reviewStages?.static || !advanceToNextPending || !mounted.current) return;
      const next = nextPendingAnswerCheck(questions, loaded, selected, copy);
      if (next !== undefined) onSelectQuestion(next);
    } catch (cause) {
      toast.show({ title: copy.loadFailed, description: message(cause), variant: "error" });
    } finally {
      setBusy(null);
    }
  };
  const choices = entry ? answerVersionChoices(entry) : [];
  const compared = comparedVersions(choices, picked?.questionId === question.id ? picked : undefined);
  const languages = inOrder(supportedLanguages);
  const firstLanguage = languages.find(language => [compared.previous, compared.latest].some(version => version?.explanation[language].trim()));
  const openLanguages: OpenLanguages = {
    isOpen: language => toggledLanguages[language] ?? language === firstLanguage,
    setOpen: (language, open) => setToggledLanguages(current => ({ ...current, [language]: open })),
  };
  const versionPanel = (side: "previous" | "latest") => {
    const version = compared[side];
    const other = compared[side === "previous" ? "latest" : "previous"];
    if (!version) return <ui.Panel className="answer-check-panel is-question" title={copy.noVersion}>
      <Row>{copy.noVersionDescription}</Row>
    </ui.Panel>;
    return <VersionPanel version={version} choices={choices.filter(choice => choice.id !== other?.id)} copy={copy} languages={languages}
      openLanguages={openLanguages} answer={(question.record.answer ?? {}) as Record<string, unknown>} locale={locale} manifestPath={manifestPath} busy={busy === version.id} disabled={Boolean(busy)}
      // Both sides are kept, so picking one never moves the other.
      onPick={id => setPicked({ questionId: question.id, previous: compared.previous?.id, latest: compared.latest?.id, [side]: id })}
      onApply={() => { if (entry) void apply(entry, version.id); }} />;
  };
  return <>
    {headerSlot && createPortal(<ui.QuestionNavigator keyboardNavigation disabled={Boolean(busy)} value={String(selected)}
      items={answerCheckNavigationItems(questions, entries, selected, copy)}
      onValueChange={value => onSelectQuestion(Number(value))} />, headerSlot)}
    {!entry ? <ui.EmptyState icon={<ListChecks />} title={copy.notChecked} description={copy.notCheckedDescription} />
      : <div className="answer-check-columns" key={question.id}>
        <QuestionPanel question={question} copy={copy} locale={locale} manifestPath={manifestPath} supportedLanguages={supportedLanguages}
          contextChip={contextChip} reviewing={busy === "review"} disabled={Boolean(busy)} onToggleReviewed={advance => void toggleReviewed(advance)} onOpen={onOpenQuestion} />
        {versionPanel("previous")}
        {versionPanel("latest")}
      </div>}
  </>;
}
