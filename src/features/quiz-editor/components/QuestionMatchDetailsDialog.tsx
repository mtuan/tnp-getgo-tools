import { useState, type FormEvent, type ReactNode } from "react";
import { Wrench } from "lucide-react";
import * as ui from "../../../shared/ui";
import { formatAuthoringChoice, type RuntimeQuestion } from "./question-service";
import type { MatchCopy } from "./QuestionMatchIndicator";
import {
  questionContentDifferences,
  type QuestionContentDifference,
} from "../domain/question-comparison";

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
  comparisonWhitespaceHint: string;
  comparisonFix: string;
};

type DiffPart = { kind: "equal" | "dynamic" | "static"; value: string };

function tokenize(value: string): string[] {
  return value.match(/(\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_])/gu) ?? [];
}

function diffText(dynamicValue: string, staticValue: string): DiffPart[] {
  const left = tokenize(dynamicValue);
  const right = tokenize(staticValue);
  const lengths = Array.from({ length: left.length + 1 }, () =>
    new Uint32Array(right.length + 1));
  for (let leftIndex = left.length - 1; leftIndex >= 0; leftIndex -= 1) {
    for (let rightIndex = right.length - 1; rightIndex >= 0; rightIndex -= 1) {
      lengths[leftIndex][rightIndex] = left[leftIndex] === right[rightIndex]
        ? lengths[leftIndex + 1][rightIndex + 1] + 1
        : Math.max(lengths[leftIndex + 1][rightIndex], lengths[leftIndex][rightIndex + 1]);
    }
  }
  const parts: DiffPart[] = [];
  const append = (kind: DiffPart["kind"], value: string) => {
    const previous = parts.at(-1);
    if (previous?.kind === kind) previous.value += value;
    else parts.push({ kind, value });
  };
  let leftIndex = 0;
  let rightIndex = 0;
  while (leftIndex < left.length || rightIndex < right.length) {
    if (left[leftIndex] === right[rightIndex]) {
      append("equal", left[leftIndex]);
      leftIndex += 1;
      rightIndex += 1;
    } else if (
      rightIndex >= right.length
      || (leftIndex < left.length
        && lengths[leftIndex + 1][rightIndex] >= lengths[leftIndex][rightIndex + 1])
    ) {
      append("dynamic", left[leftIndex]);
      leftIndex += 1;
    } else {
      append("static", right[rightIndex]);
      rightIndex += 1;
    }
  }
  return parts;
}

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
      : <mark key={index} className={`question-match-highlight is-${side}`}>
          {visibleDifference(part.value)}
        </mark>;
  })}</pre>;
}

function DifferenceRow({ difference, copy, onFix, busy, pathLabel, actionIcon }: {
  difference: QuestionContentDifference;
  copy: MatchDetailsCopy;
  onFix?: () => void;
  busy?: boolean;
  pathLabel?(path: string): string;
  actionIcon?: ReactNode;
}) {
  const dynamicValue = displayValue(difference.dynamicValue, copy);
  const staticValue = displayValue(difference.staticValue, copy);
  const parts = diffText(dynamicValue, staticValue);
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

export function QuestionDifferencesDialog({ differences, copy, onClose, onFix, onFixAll, fixAllLabel, actionIcon, pathLabel, controls }: {
  differences: QuestionContentDifference[];
  copy: MatchDetailsCopy;
  onClose(): void;
  onFix?(difference: QuestionContentDifference): Promise<void>;
  onFixAll?(): Promise<void>;
  fixAllLabel?: string;
  actionIcon?: ReactNode;
  pathLabel?(path: string): string;
  controls?: ReactNode;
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
      <span><i className="is-dynamic" />{copy.comparisonDynamicOnly}</span>
      <span><i className="is-static" />{copy.comparisonStaticOnly}</span>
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
