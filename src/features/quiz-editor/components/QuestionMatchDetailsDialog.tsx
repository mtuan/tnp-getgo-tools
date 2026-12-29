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
import { MathText } from "../../../shared/ui/MathText";

export type MatchDetailsCopy = MatchCopy & {
  comparisonDetailsTitle: string;
  comparisonDetailsDescription: string;
  comparisonDynamicValue: string;
  comparisonStaticValue: string;
  comparisonNoDifferences: string;
  comparisonExplanationEnglish: string;
  comparisonExplanationVietnamese: string;
  comparisonExplanationImages: string;
  comparisonEnglishText: string;
  comparisonVietnameseText: string;
  comparisonImages: string;
  comparisonAnswerType: string;
  comparisonCorrectAnswer: string;
  comparisonOtherChoice: string;
  comparisonChoice: string;
  comparisonVietnameseChoice: string;
  comparisonVietnameseChoices: string;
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

export function differenceLabel(path: string, copy: MatchDetailsCopy): string {
  if (path === "explanation.en") return copy.comparisonExplanationEnglish;
  if (path === "explanation.vi") return copy.comparisonExplanationVietnamese;
  if (path === "explanation.images") return copy.comparisonExplanationImages;
  if (path === "text_en") return copy.comparisonEnglishText;
  if (path === "text_vn") return copy.comparisonVietnameseText;
  if (path === "images") return copy.comparisonImages;
  if (path === "answer.type") return copy.comparisonAnswerType;
  if (path === "answer.correct") return copy.comparisonCorrectAnswer;
  if (path === "answer.otherChoiceKey") return copy.comparisonOtherChoice;
  if (path.startsWith("answer.choices."))
    return copy.comparisonChoice.replace("{choice}", path.slice("answer.choices.".length));
  if (path === "answer.choices_vn") return copy.comparisonVietnameseChoices;
  if (path.startsWith("answer.choices_vn."))
    return copy.comparisonVietnameseChoice.replace("{choice}", path.slice("answer.choices_vn.".length));
  return copy.comparisonAnswerField.replace("{field}", path.replace(/^answer\./, ""));
}

function displayValue(value: unknown, copy: MatchDetailsCopy): string {
  if (value === undefined || value === null || value === "")
    return copy.comparisonEmptyValue;
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

type RenderAssetImage = (reference: string, alt: string) => ReactNode;

function DifferenceValue({ side, parts, value, renderMarkdown = false, renderAssetImage }: {
  side: "dynamic" | "static";
  parts: DiffPart[];
  value: string;
  renderMarkdown?: boolean;
  renderAssetImage?: RenderAssetImage;
}) {
  if (renderMarkdown) {
    const change = parts.find(part => part.kind === side)?.change;
    return <div className={`question-match-rendered-value${change ? ` is-${change}` : ""}`}>
      <MathText value={value} markdown renderAssetImage={renderAssetImage} />
    </div>;
  }
  return <pre>{parts.map((part, index) => {
    if (part.kind !== "equal" && part.kind !== side) return null;
    return part.kind === "equal"
      ? <span key={index}>{part.value}</span>
      : <mark key={index} className={`question-match-highlight is-${part.change}`}>
          {visibleDifference(part.value)}
        </mark>;
  })}</pre>;
}

function DifferenceRow({ difference, copy, onFix, busy, pathLabel, actionIcon, newSide, staticFirst = false, showSideLabels = true, renderMarkdown = false, renderAssetImage, sideAction }: {
  difference: QuestionContentDifference;
  sideAction?(side: "dynamic" | "static"): ReactNode;
  copy: MatchDetailsCopy;
  onFix?: () => void;
  busy?: boolean;
  pathLabel?(path: string): string | undefined;
  actionIcon?: ReactNode;
  newSide: "dynamic" | "static";
  staticFirst?: boolean;
  showSideLabels?: boolean;
  renderMarkdown?: boolean;
  renderAssetImage?: RenderAssetImage;
}) {
  const dynamicValue = displayValue(difference.dynamicValue, copy);
  const staticValue = displayValue(difference.staticValue, copy);
  const parts = questionTextDiff(dynamicValue, staticValue, newSide);
  const markdownValue = renderMarkdown && (difference.path === "text_en" || difference.path === "text_vn"
    || difference.path === "explanation.en" || difference.path === "explanation.vi"
    || /^answer\.choices(?:_vn)?\./.test(difference.path));
  const sides = staticFirst ? ["static", "dynamic"] as const : ["dynamic", "static"] as const;
  const label = pathLabel?.(difference.path) ?? differenceLabel(difference.path, copy);
  return <article className="question-match-difference">
    {sideAction ? <h3 className="has-side-actions">
      <span className="question-match-heading-cell"><span>{label}</span>{sideAction(sides[0])}</span>
      <span className="question-match-heading-cell">{sideAction(sides[1])}</span>
    </h3> : <h3>{label}{onFix && <ui.Button variant="icon" color="primary"
      title={copy.comparisonFix} aria-label={copy.comparisonFix} icon={actionIcon ?? <Wrench size={16} />}
      disabled={busy} onClick={onFix} />}</h3>}
    <div className={`question-match-values question-surface${staticFirst ? " is-static-first" : ""}`}>
      {sides.map(side => <section key={side}>
        {showSideLabels && <h4>{side === "static" ? copy.comparisonStaticValue : copy.comparisonDynamicValue}</h4>}
        <DifferenceValue side={side} parts={parts}
          value={side === "static" ? staticValue : dynamicValue} renderMarkdown={markdownValue}
          renderAssetImage={renderAssetImage} />
      </section>)}
    </div>
  </article>;
}

export function QuestionDifferencesList({ differences, copy, busy, onFix, actionIcon, pathLabel, newSide = "dynamic", showLegend = true, staticFirst = false, showSideLabels = true, renderMarkdown = false, renderAssetImage, sideAction }: {
  differences: QuestionContentDifference[];
  copy: MatchDetailsCopy;
  busy?: boolean;
  onFix?(difference: QuestionContentDifference): void;
  actionIcon?: ReactNode;
  pathLabel?(path: string): string | undefined;
  newSide?: "dynamic" | "static";
  showLegend?: boolean;
  staticFirst?: boolean;
  showSideLabels?: boolean;
  renderMarkdown?: boolean;
  /** Resolves `asset:` markdown images; without it they render as raw, broken URLs. */
  renderAssetImage?: RenderAssetImage;
  /** A control rendered beside each side's value, e.g. to keep that side for the field. */
  sideAction?(difference: QuestionContentDifference, side: "dynamic" | "static"): ReactNode;
}) {
  return <>
    {showLegend && <QuestionDifferenceLegend copy={copy} />}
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
            staticFirst={staticFirst}
            showSideLabels={showSideLabels}
            renderMarkdown={renderMarkdown}
            renderAssetImage={renderAssetImage}
            sideAction={sideAction ? side => sideAction(difference, side) : undefined}
            onFix={onFix ? () => onFix(difference) : undefined}
          />)}
        </div>
      : <p className="question-match-empty">{copy.comparisonNoDifferences}</p>}
  </>;
}

export function QuestionDifferenceLegend({ copy }: { copy: MatchDetailsCopy }) {
  return <div className="question-match-legend" aria-label={copy.comparisonWhitespaceHint}>
      <span><i className="is-added" />{copy.comparisonAdded}</span>
      <span><i className="is-updated" />{copy.comparisonUpdated}</span>
      <span><i className="is-deleted" />{copy.comparisonDeleted}</span>
      <small>{copy.comparisonWhitespaceHint}</small>
    </div>;
}

export function QuestionDifferencesDialog({ differences, copy, onClose, onFix, onFixAll, fixAllLabel, actionIcon, pathLabel, controls, newSide = "dynamic" }: {
  differences: QuestionContentDifference[];
  copy: MatchDetailsCopy;
  onClose(): void;
  onFix?(difference: QuestionContentDifference): Promise<void>;
  onFixAll?(): Promise<void>;
  fixAllLabel?: string;
  actionIcon?: ReactNode;
  pathLabel?(path: string): string | undefined;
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
    <QuestionDifferencesList differences={differences} copy={copy} busy={busy}
      pathLabel={pathLabel} actionIcon={actionIcon} newSide={newSide}
      onFix={onFix ? difference => run(() => onFix(difference)) : undefined} />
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
