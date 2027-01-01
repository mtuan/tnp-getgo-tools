import { QuestionHeading } from "./QuestionHeading";
import { questionMarksNote } from "./question-marks-note";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { Check, FlaskConical, Monitor, RotateCcw, Smartphone } from "lucide-react";
import { checkAnswer, isMarkedQuestion } from "@tnp/getgo-logics/domain";
import type { AppSettings, ContestQuizQuestionRecord } from "../../../shared/domain/models";
import { ActionMenuAction } from "../../../shared/ui/ActionMenuAction";
import { Button } from "../../../shared/ui/Button";
import { SegmentedControl } from "../../../shared/ui/SegmentedControl";
import { DialogFrame } from "../../../shared/ui/DialogFrame";
import { QuestionReviewPreview } from "../../../shared/ui/QuestionPreview";
import { withGenerateShortcut } from "../../../shared/ui/generate-shortcut";
import { useGenerateShortcut } from "../../../shared/ui/useGenerateShortcut";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { isAnswerComplete, questionTestPayload } from "./question-test-payload";
import { QuestionTestAnswer, type QuestionTestPhase } from "./QuestionTestAnswer";
import { QuestionTestLanguageContext, useQuestionTestLanguage } from "./question-test-language";
import { QuestionTestPhoneContext, useQuestionTestSize } from "./question-test-size";
import { questionService, type RuntimeQuestion } from "./question-service";

/** The quiz's questions, so a tested question also shows the context (passage) it uses. */
export const QuestionTestQuizContext = createContext<readonly ContestQuizQuestionRecord[]>([]);

interface QuestionTestProps {
  locale: AppSettings["locale"];
  /** What the card shows now, unsaved edits included. */
  question: RuntimeQuestion;
  record: ContestQuizQuestionRecord;
  manifestPath: string;
  supportedLanguages: Array<"en" | "vi">;
  /** Dynamic questions: another version, for trying again once the answer is known; the card keeps its own. */
  onNewVersion?(): Promise<RuntimeQuestion>;
}

/** A question card's header action: tries the question as a student. Nothing is saved. */
export function QuestionTestButton({ disabled = false, question, ...props }: Omit<QuestionTestProps, "question"> & {
  question: RuntimeQuestion | undefined;
  disabled?: boolean;
}) {
  const copy = (props.locale === "vi" ? vi : en).questionTest;
  const [tested, setTested] = useState<RuntimeQuestion | null>(null);
  const close = useCallback(() => setTested(null), []);
  return <>
    <ActionMenuAction label={copy.action} icon={<FlaskConical size={16} />}
      disabled={disabled || !question} onSelect={() => question && setTested(question)} />
    {tested && <QuestionTestDialog {...props} question={tested} onClose={close} />}
  </>;
}

/** Looks and works like the GetGo app's practice window (WeakPointExerciseModal in tnp-getgo-web). */
export function QuestionTestDialog({ locale, question: tested, record, manifestPath, supportedLanguages, onNewVersion, onClose }: QuestionTestProps & { onClose(): void }) {
  const copy = (locale === "vi" ? vi : en).questionTest;
  const quiz = useContext(QuestionTestQuizContext);
  const [size, toggleSize] = useQuestionTestSize();
  const phone = size === "phone";
  const [language, chooseLanguage] = useQuestionTestLanguage(supportedLanguages);
  const shownLanguages = useMemo<Array<"en" | "vi">>(() => language === "both" ? ["en", "vi"] : [language], [language]);
  const [question, setQuestion] = useState(tested);
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState("");
  const [phase, setPhase] = useState<QuestionTestPhase>("answering");
  const [right, setRight] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runtime = useMemo(() => questionTestPayload(question), [question]);
  // As in the GetGo app, an explanation in only the other language still shows.
  const shownQuestion = useMemo(() => {
    const { explanation } = question;
    const other = language === "vi" ? explanation?.en : explanation?.vi;
    return language === "both" || !explanation || String(explanation[language] ?? "").trim() || !other ? question
      : { ...question, explanation: { ...explanation, [language]: other } };
  }, [language, question]);
  const contextRef = "contextRef" in record ? record.contextRef
    : quiz.find(item => String(item.question_no) === String(record.question_no))?.contextRef;
  const context = contextRef ? quiz.find(item => item.kind === "context" && item.contextId === contextRef) : undefined;

  const submit = () => {
    if (!isMarkedQuestion(runtime)) return setPhase("finished");
    const result = checkAnswer(runtime, answer);
    setRight(result.correct);
    setPhase(result.correct ? "finished" : "wrong");
    setError(result.error ? `${copy.verifierError} ${result.error}` : null);
  };
  /** Empties the answer; the question keeps its values. */
  const startAgain = () => {
    setAttempt(current => current + 1);
    setAnswer("");
    setPhase("answering");
    setError(null);
  };
  const newVersion = async () => {
    if (!onNewVersion) return;
    setGenerating(true);
    try {
      setQuestion(await onNewVersion());
      startAgain();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setGenerating(false);
    }
  };

  // "Again" makes a new version, so the shortcut works while that button is shown.
  const againButton = useGenerateShortcut();

  const heading = <QuestionHeading number={record.question_no} question={record} locale={locale} />;
  const sizeLabel = phone ? copy.normalSize : copy.phoneSize;
  return <DialogFrame className={`question-test-dialog${phone ? " is-phone" : ""}`} presentation="modal" hideTitleBar busy={false} error={error} onClose={onClose}
    title={`${copy.title.replace("{number}", String(record.question_no))}${questionMarksNote(record, locale)}`}
    onSubmit={() => { if (phase === "answering" && isAnswerComplete(answer, runtime.inputParts?.length)) submit(); }}
    headerAction={<Button variant="icon" icon={phone ? <Monitor /> : <Smartphone />} aria-label={sizeLabel} title={sizeLabel} onClick={toggleSize} />}
    footer={<>
      {supportedLanguages.length > 1 && <SegmentedControl className="question-test-language" ariaLabel={copy.language} value={language} onValueChange={chooseLanguage}
        options={[{ value: "en", label: "EN" }, { value: "vi", label: "VI" }, { value: "both", label: copy.bothLanguages }]} />}
      {phase === "wrong"
        ? <Button color="neutral" onClick={() => { setRight(false); setPhase("finished"); }}>{copy.giveUp}</Button>
        : <Button color="neutral" onClick={onClose}>{copy.close}</Button>}
      {phase === "answering"
        ? <Button type="submit" variant="solid" disabled={!isAnswerComplete(answer, runtime.inputParts?.length)}>{phone ? copy.submitPhone : copy.submit}</Button>
        : phase === "wrong"
          ? <Button variant="solid" color="danger" icon={<RotateCcw size={16} />} onClick={startAgain}>{phone ? copy.again : copy.retryAfterWrong}</Button>
          : <Button ref={onNewVersion ? againButton : undefined} variant="solid" color={right ? "success" : "primary"} icon={<RotateCcw size={16} />}
              title={onNewVersion ? withGenerateShortcut(copy.again) : undefined}
              loading={generating} onClick={() => onNewVersion ? void newVersion() : startAgain()}>
              {copy.again}
            </Button>}
    </>}>
    {context && <QuestionReviewPreview heading={heading} hideAnswer question={questionService.loadStatic(context).question}
      manifestPath={manifestPath} supportedLanguages={shownLanguages} locale={locale} />}
    <QuestionReviewPreview heading={context ? undefined : heading} question={shownQuestion} manifestPath={manifestPath} supportedLanguages={shownLanguages} locale={locale}
      hideExplanation={phase !== "finished"}
      answerSlot={<>
        <QuestionTestLanguageContext.Provider value={language}><QuestionTestPhoneContext.Provider value={phone}><QuestionTestAnswer key={attempt} seed={String(attempt)} question={question} runtime={runtime} answer={answer} phase={phase}
          manifestPath={manifestPath} copy={copy} onChange={setAnswer} /></QuestionTestPhoneContext.Provider></QuestionTestLanguageContext.Provider>
        {phase === "finished" && right && <p className="question-test-correct" role="status"><Check size={18} strokeWidth={3} />{copy.correct}</p>}
      </>} />
  </DialogFrame>;
}
