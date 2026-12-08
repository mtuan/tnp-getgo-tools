import { useState, type FormEvent, type ReactNode } from "react";
import { Wrench } from "lucide-react";
import * as ui from "../../../shared/ui";
import { formatAuthoringChoice, type RuntimeQuestion } from "./question-service";
import type { MatchCopy } from "./QuestionMatchIndicator";
import {
  questionContentDifferences,
  type QuestionContentDifference,
} from "../domain/question-comparison";
import { questionTextDiff, type DiffPart } from "../domain/question-text-diff";

export type MatchDetailsCopy = MatchCopy & {
  comparisonDetailsTitle: string;
  comparisonDetailsDescription: string;
  comparisonDynamicValue: string;
  comparisonStaticValue: string;
  comparisonNoDifferences: string;
  comparisonEnglishText: string;
  comparisonVietnameseText: string;
  comparisonImages: string;
  comparisonAnswerType: string;
  comparisonCorrectAnswer: string;
  comparisonOtherChoice: string;
  comparisonChoice: string;
  comparisonAnswerField: string;
  comparisonEmptyValue: string;
  comparisonDynamicOnly: string;
  comparisonStaticOnly: string;
  comparisonAdded: string;
  comparisonUpdated: string;
  comparisonDeleted: string;
  comparisonWhitespaceHint: string;
  comparisonFix: string;
};

function visibleDifference(value: string): string {
  return value.replace(/ /g, "·").replace(/\t/g, "→").replace(/\n/g, "↵\n");
}

function differenceLabel(path: string, copy: MatchDetailsCopy): string {
  if (path === "text_en") return copy.comparisonEnglishText;
  if (path === "text_vn") return copy.comparisonVietnameseText;
  if (path === "images") return copy.comparisonImages;
  if (path === "answer.type") return copy.comparisonAnswerType;
  if (path === "answer.correct") return copy.comparisonCorrectAnswer;
  if (path === "answer.otherChoiceKey") return copy.comparisonOtherChoice;
  if (path.startsWith("answer.choices."))
    return copy.comparisonChoice.replace("{choice}", path.slice("answer.choices.".length));
  return copy.comparisonAnswerField.replace("{field}", path.replace(/^answer\./, ""));
}

function displayValue(value: unknown, copy: MatchDetailsCopy): string {
  if (value === undefined || value === null || value === "")
    return copy.comparisonEmptyValue;
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

function DifferenceValue({ side, parts }: {
  side: "dynamic" | "static";
  parts: DiffPart[];
}) {
  return <pre>{parts.map((part, index) => {
    if (part.kind !== "equal" && part.kind !== side) return null;
    return part.kind === "equal"
      ? <span key={index}>{part.value}</span>
      : <mark key={index} className={`question-match-highlight is-${part.change}`}>
          {visibleDifference(part.value)}
        </mark>;
  })}</pre>;
}

function DifferenceRow({ difference, copy, onFix, busy, pathLabel, actionIcon, newSide }: {
  difference: QuestionContentDifference;
  copy: MatchDetailsCopy;
  onFix?: () => void;
  busy?: boolean;
  pathLabel?(path: string): string;
  actionIcon?: ReactNode;
  newSide: "dynamic" | "static";
}) {
  const dynamicValue = displayValue(difference.dynamicValue, copy);
  const staticValue = displayValue(difference.staticValue, copy);
  const parts = questionTextDiff(dynamicValue, staticValue, newSide);
  return <article className="question-match-difference">
    <h3>{pathLabel?.(difference.path) ?? differenceLabel(difference.path, copy)}{onFix && <ui.Button variant="icon" color="primary"
      title={copy.comparisonFix} aria-label={copy.comparisonFix} icon={actionIcon ?? <Wrench size={16} />}
      disabled={busy} onClick={onFix} />}</h3>
    <div className="question-match-values">
      <section>
        <h4>{copy.comparisonDynamicValue}</h4>
        <DifferenceValue side="dynamic" parts={parts} />
      </section>
      <section>
        <h4>{copy.comparisonStaticValue}</h4>
        <DifferenceValue side="static" parts={parts} />
      </section>
    </div>
  </article>;
}

export function QuestionDifferencesDialog({ differences, copy, onClose, onFix, onFixAll, fixAllLabel, actionIcon, pathLabel, controls, newSide = "dynamic" }: {
  differences: QuestionContentDifference[];
  copy: MatchDetailsCopy;
  onClose(): void;
  onFix?(difference: QuestionContentDifference): Promise<void>;
  onFixAll?(): Promise<void>;
  fixAllLabel?: string;
  actionIcon?: ReactNode;
  pathLabel?(path: string): string;
  controls?: ReactNode;
  newSide?: "dynamic" | "static";
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    void action().catch(cause => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setBusy(false));
  };
  return <ui.DialogFrame
    presentation="modal"
    className="question-match-dialog"
    title={copy.comparisonDetailsTitle}
    busy={busy}
    error={error}
    hideFooter={!onFixAll}
    footer={onFixAll ? <ui.Button
      variant="solid"
      color="primary"
      icon={actionIcon ?? <Wrench size={16} />}
      loading={busy}
      disabled={busy || differences.length === 0}
      onClick={() => run(onFixAll)}
    >{fixAllLabel}</ui.Button> : undefined}
    onClose={onClose}
    onSubmit={(event: FormEvent) => event.preventDefault()}
  >
    <p className="question-match-description">{copy.comparisonDetailsDescription}</p>
    {controls}
    <div className="question-match-legend" aria-label={copy.comparisonWhitespaceHint}>
      <span><i className="is-added" />{copy.comparisonAdded}</span>
      <span><i className="is-updated" />{copy.comparisonUpdated}</span>
      <span><i className="is-deleted" />{copy.comparisonDeleted}</span>
      <small>{copy.comparisonWhitespaceHint}</small>
    </div>
    {differences.length
      ? <div className="question-match-differences">
          {differences.map((difference) => <DifferenceRow
            key={difference.path}
            difference={difference}
            copy={copy}
            busy={busy}
            pathLabel={pathLabel}
            actionIcon={actionIcon}
            newSide={newSide}
            onFix={onFix ? () => {
              run(() => onFix(difference));
            } : undefined}
          />)}
        </div>
      : <p className="question-match-empty">{copy.comparisonNoDifferences}</p>}
  </ui.DialogFrame>;
}

export function QuestionMatchDetailsDialog({ dynamicQuestion, staticQuestion, copy, onClose, onFix }: {
  dynamicQuestion: RuntimeQuestion;
  staticQuestion: RuntimeQuestion;
  copy: MatchDetailsCopy;
  onClose(): void;
  onFix?(difference: QuestionContentDifference): Promise<void>;
}) {
  return <QuestionDifferencesDialog
    differences={questionContentDifferences(
      dynamicQuestion,
      staticQuestion,
      formatAuthoringChoice,
    )}
    copy={copy}
    onClose={onClose}
    onFix={onFix}
  />;
}
