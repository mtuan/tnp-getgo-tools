import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { ExternalLink, Replace } from "lucide-react";
import type { AppSettings, ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { UnicodeSymbolPicker } from "../../../../shared/ui/UnicodeSymbolPicker";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { questionReviewStageIsVerified, withQuestionStatus } from "../../../quiz-editor/domain/question-status";
import { reloadDynamicReviewEditors } from "./QuizDynamicBulkReview";

type Text = typeof en.quizSearchReplace;
type Path = Array<string | number>;
type Stage = "static" | "dynamic";
type Field = { id: string; stage: Stage; path: Path; label: string; value: string };
type Hit = { index: number; match: string; replacement: string };
type Row = Field & { key: string; record: ContestQuizQuestionRecord; hits: Hit[] };
type Options = { find: string; replace: string; matchCase: boolean; wholeWord: boolean; regex: boolean };

const DYNAMIC_KEYS = ["paramsGeneratorTs", "questionGeneratorTs", "originParamsTs", "explanationGeneratorTs"] as const;
const CONTEXT = 36;
const MAX_HITS_SHOWN = 5;
const copyFor = (locale: AppSettings["locale"]) => (locale === "vi" ? vi : en).quizSearchReplace;
const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const editable = (value: unknown): value is string => typeof value === "string" && !value.startsWith("asset:");

/** Every text a person can search in one question: Static content, answer, choices, explanation, solutions and the generator code. */
function questionFields(record: ContestQuizQuestionRecord, text: Text, scope: Record<Stage, boolean>): Field[] {
  const fields: Field[] = [];
  const add = (stage: Stage, path: Path, label: string, value: unknown) => {
    if (editable(value)) fields.push({ id: path.join("."), stage, path, label, value });
  };
  const addText = (stage: Stage, path: Path, label: string, value: unknown) => {
    if (Array.isArray(value)) value.forEach((line, index) => add(stage, [...path, index], `${label} ${index + 1}`, line));
    else add(stage, path, label, value);
  };
  // Strings anywhere below a node, apart from keys that are identifiers rather than wording.
  const walk = (stage: Stage, path: Path, label: string, value: unknown, skip: (key: string, parent: Record<string, unknown>) => boolean) => {
    if (Array.isArray(value)) value.forEach((item, index) => walk(stage, [...path, index], `${label} ${index + 1}`, item, skip));
    else if (isPlainObject(value)) Object.entries(value).forEach(([key, item]) => {
      if (!skip(key, value)) walk(stage, [...path, key], `${label} · ${key}`, item, skip);
    });
    else add(stage, path, label, value);
  };
  if (scope.static) {
    addText("static", ["text_en"], text.fields.textEn, record.text_en);
    addText("static", ["text_vn"], text.fields.textVi, record.text_vn);
    const answer = record.answer;
    if (isPlainObject(answer)) {
      const choices = answer.choices;
      const hasChoices = isPlainObject(choices) && Object.keys(choices).length > 0;
      if (hasChoices) Object.entries(choices).forEach(([key, value]) =>
        add("static", ["answer", "choices", key], text.fields.choice.replace("{key}", key), value));
      // Choice letters in `correct` are keys, not wording, so they are never replaced.
      Object.entries(answer).forEach(([key, value]) => {
        if (key === "type" || key === "choices" || (key === "correct" && hasChoices)) return;
        walk("static", ["answer", key], key === "correct" ? text.fields.answer : `${text.fields.answer} · ${key}`, value,
          inner => inner === "type");
      });
    }
    const explanation = record.explanation;
    if (isPlainObject(explanation)) {
      add("static", ["explanation", "en"], text.fields.explanationEn, explanation.en);
      add("static", ["explanation", "vi"], text.fields.explanationVi, explanation.vi);
    }
    if (Array.isArray(record.solutions))
      walk("static", ["solutions"], text.fields.solution, record.solutions,
        key => key === "id" || key === "type" || key === "images" || key === "assets");
  }
  if (scope.dynamic && record.advancedDynamic) {
    for (const key of DYNAMIC_KEYS) add("dynamic", ["advancedDynamic", key], text.fields[key], record.advancedDynamic[key]);
  }
  return fields;
}

function buildPattern(options: Options): RegExp {
  const source = options.regex ? options.find : options.find.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const word = "[\\p{L}\\p{N}_]";
  return new RegExp(options.wholeWord ? `(?<!${word})(?:${source})(?!${word})` : source,
    `gu${options.matchCase ? "" : "i"}`);
}

/** In regex mode, $& / $1..$99 / $<name> / $$ work as in String.replace; otherwise the replacement is literal. */
function expandReplacement(options: Options, args: unknown[]): string {
  if (!options.regex) return options.replace;
  const match = args[0] as string;
  const named = isPlainObject(args[args.length - 1]) ? args[args.length - 1] as Record<string, string | undefined> : undefined;
  const groups = args.slice(1, named ? -3 : -2) as Array<string | undefined>;
  return options.replace.replace(/\$(\$|&|<([^>]+)>|\d{1,2})/g, (token, kind: string, name?: string) => {
    if (kind === "$") return "$";
    if (kind === "&") return match;
    if (name !== undefined) return named?.[name] ?? "";
    const index = Number(kind);
    return index >= 1 && index <= groups.length ? groups[index - 1] ?? "" : token;
  });
}

function replaceAll(value: string, pattern: RegExp, options: Options, onHit?: (hit: Hit) => void): string {
  pattern.lastIndex = 0;
  return value.replace(pattern, (...args: unknown[]) => {
    const match = args[0] as string;
    const named = isPlainObject(args[args.length - 1]);
    const index = args[args.length - (named ? 3 : 2)] as number;
    const replacement = expandReplacement(options, args);
    onHit?.({ index, match, replacement });
    return replacement;
  });
}

function setAtPath<T>(target: T, path: Path, value: string): T {
  const root = structuredClone(target) as Record<string | number, unknown>;
  let node = root;
  path.slice(0, -1).forEach(key => { node = node[key] as Record<string | number, unknown>; });
  node[path[path.length - 1]] = value;
  return root as T;
}

/** Applies the replacement to the given rows; each changed stage of a question goes back to unreviewed. */
function replacedRecords(rows: Row[], options: Options): ContestQuizQuestionRecord[] {
  const pattern = buildPattern(options);
  const changed = new Map<string, { record: ContestQuizQuestionRecord; stages: Set<Stage> }>();
  for (const row of rows) {
    const key = String(row.record.question_no);
    const entry = changed.get(key) ?? { record: row.record, stages: new Set<Stage>() };
    const value = replaceAll(row.value, pattern, options);
    if (value === row.value) continue;
    entry.record = setAtPath(entry.record, row.path, value);
    entry.stages.add(row.stage);
    changed.set(key, entry);
  }
  return [...changed.values()].map(({ record, stages }) => {
    const staticReviewed = !stages.has("static") && questionReviewStageIsVerified(record, "static");
    const dynamicReviewed = !stages.has("dynamic") && questionReviewStageIsVerified(record, "dynamic");
    return withQuestionStatus({ ...record, reviewStages: { static: staticReviewed, dynamic: dynamicReviewed } },
      staticReviewed && dynamicReviewed ? "verified" : "pending");
  }).sort((a, b) => Number(a.question_no) - Number(b.question_no));
}

function findRows(questions: ContestQuizQuestionRecord[], options: Options, scope: Record<Stage, boolean>, text: Text):
  { rows: Row[]; invalid?: string } {
  if (!options.find) return { rows: [] };
  let pattern: RegExp;
  try {
    pattern = buildPattern(options);
  } catch (cause) {
    return { rows: [], invalid: errorMessage(cause) };
  }
  const rows: Row[] = [];
  for (const record of questions) {
    for (const field of questionFields(record, text, scope)) {
      const hits: Hit[] = [];
      replaceAll(field.value, pattern, options, hit => { if (hit.match) hits.push(hit); });
      if (hits.length) rows.push({ ...field, key: `${record.question_no}|${field.id}`, record, hits });
    }
  }
  return { rows };
}

function Snippet({ value, hit }: { value: string; hit: Hit }) {
  const start = Math.max(0, hit.index - CONTEXT);
  const end = Math.min(value.length, hit.index + hit.match.length + CONTEXT);
  return <code className="quiz-search-replace-snippet">
    {start > 0 && "…"}{value.slice(start, hit.index)}
    <del>{hit.match}</del>{hit.replacement && <ins>{hit.replacement}</ins>}
    {value.slice(hit.index + hit.match.length, end)}{end < value.length && "…"}
  </code>;
}

/** Same checkbox markup as the dialog forms (ui/Form), so the options look like every other dialog option. */
function Option({ checked, label, onChange }: { checked: boolean; label: string; onChange(checked: boolean): void }) {
  return <label className="schema-checkbox">
    <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
    <span>{label}</span>
  </label>;
}

/** Text input with the common symbol picker on its right; a picked symbol replaces the selection at the caret. */
function SymbolInput({ value, onChange, ...props }: { value: string; onChange(value: string): void; placeholder: string;
  autoFocus?: boolean; onKeyDown(event: KeyboardEvent): void }) {
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<{ start: number; end: number } | null>(null);
  const capture = () => {
    const field = input.current;
    if (field) caret.current = { start: field.selectionStart ?? field.value.length, end: field.selectionEnd ?? field.value.length };
  };
  return <div className="quiz-search-replace-input">
    <ui.Input ref={input} {...props} value={value} onChange={event => onChange(event.target.value)} />
    <UnicodeSymbolPicker onCapture={capture} onInsert={symbol => {
      const { start, end } = caret.current ?? { start: value.length, end: value.length };
      onChange(value.slice(0, start) + symbol + value.slice(end));
      const next = start + symbol.length;
      caret.current = { start: next, end: next };
      requestAnimationFrame(() => {
        input.current?.focus();
        input.current?.setSelectionRange(next, next);
      });
    }} />
  </div>;
}

type Props = {
  locale: AppSettings["locale"];
  questions: ContestQuizQuestionRecord[];
  disabled?: boolean;
  dirty?: boolean;
  dirtyConfirm: string;
  saveMany(records: ContestQuizQuestionRecord[]): Promise<ContestQuizQuestionRecord[]>;
  onOpenQuestion(record: ContestQuizQuestionRecord): void;
  notify(title: string, description: string, error?: boolean): void;
};

/** Header button on a quiz's Static and Dynamic tabs: find and replace text across every question in the quiz. */
export function QuizSearchReplace({ locale, questions, disabled, dirty, dirtyConfirm, saveMany, onOpenQuestion, notify }: Props) {
  const text = copyFor(locale);
  const questionLabel = (locale === "vi" ? vi : en).quizCompare.questionLabel;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState<Options>({ find: "", replace: "", matchCase: true, wholeWord: false, regex: false });
  const [scope, setScope] = useState<Record<Stage, boolean>>({ static: true, dynamic: true });
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const update = (patch: Partial<Options>) => setOptions(current => ({ ...current, ...patch }));

  const search = useMemo(() => open ? findRows(questions, options, scope, text) : { rows: [] as Row[], invalid: undefined },
    [open, options, scope, questions, text]);

  const selected = search.rows.filter(row => !excluded.has(row.key));
  const matchCount = selected.reduce((total, row) => total + row.hits.length, 0);
  const totalMatches = search.rows.reduce((total, row) => total + row.hits.length, 0);
  const questionCount = new Set(search.rows.map(row => String(row.record.question_no))).size;
  const groups = useMemo(() => {
    const byQuestion = new Map<string, Row[]>();
    search.rows.forEach(row => {
      const key = String(row.record.question_no);
      byQuestion.set(key, [...byQuestion.get(key) ?? [], row]);
    });
    return [...byQuestion.values()];
  }, [search.rows]);

  const toggle = (keys: string[], include: boolean) => setExcluded(current => {
    const next = new Set(current);
    keys.forEach(key => include ? next.delete(key) : next.add(key));
    return next;
  });

  const apply = async () => {
    if (!selected.length || busy) return;
    if (dirty && !window.confirm(dirtyConfirm)) return;
    const records = replacedRecords(selected, options);
    if (!records.length) return;
    setBusy(true);
    setError(null);
    try {
      await saveMany(records);
      notify(text.doneTitle, text.doneDescription
        .replace("{matches}", String(matchCount)).replace("{questions}", String(records.length)));
      setExcluded(new Set());
      setOpen(false);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      // Reload the dynamic editor even after a failed batch, since some questions may already be saved.
      reloadDynamicReviewEditors();
      setBusy(false);
    }
  };

  const stopEnter = (event: KeyboardEvent) => { if (event.key === "Enter") event.preventDefault(); };
  let summary: ReactNode = text.empty;
  if (search.invalid) summary = <span className="is-error">{text.invalidPattern.replace("{error}", search.invalid)}</span>;
  else if (options.find) summary = totalMatches
    ? text.summary.replace("{matches}", String(totalMatches)).replace("{fields}", String(search.rows.length))
      .replace("{questions}", String(questionCount))
    : text.noMatches;

  return <>
    <ui.Button variant="icon" color="neutral" icon={<Replace size={17} />}
      title={text.button} aria-label={text.button}
      disabled={disabled || !questions.length} onClick={() => { setError(null); setOpen(true); }} />
    {open && <ui.DialogFrame presentation="modal" className="quiz-search-replace-dialog" title={text.title}
      busy={busy} error={error} onClose={() => !busy && setOpen(false)} onSubmit={() => void apply()}
      submitLabel={text.apply.replace("{count}", String(matchCount))} submitDisabled={!matchCount}
      processingLabel={text.processing}>
      <div className="quiz-search-replace-form">
        <label>
          <span>{text.find}</span>
          <SymbolInput autoFocus value={options.find} placeholder={text.findPlaceholder} onKeyDown={stopEnter}
            onChange={find => update({ find })} />
        </label>
        <label>
          <span>{text.replace}</span>
          <SymbolInput value={options.replace} placeholder={text.replacePlaceholder} onKeyDown={stopEnter}
            onChange={replace => update({ replace })} />
        </label>
        <div className="quiz-search-replace-options">
          <Option checked={options.matchCase} label={text.matchCase} onChange={matchCase => update({ matchCase })} />
          <Option checked={options.wholeWord} label={text.wholeWord} onChange={wholeWord => update({ wholeWord })} />
          <Option checked={options.regex} label={text.regex} onChange={regex => update({ regex })} />
          <span className="quiz-search-replace-divider" />
          <Option checked={scope.static} label={text.scopeStatic} onChange={value => setScope(current => ({ ...current, static: value }))} />
          <Option checked={scope.dynamic} label={text.scopeDynamic} onChange={value => setScope(current => ({ ...current, dynamic: value }))} />
        </div>
      </div>
      <div className="quiz-search-replace-summary">
        {search.rows.length > 0 && <ui.Checkbox ariaLabel={text.selectAll}
          checked={selected.length === search.rows.length}
          indeterminate={selected.length > 0 && selected.length < search.rows.length}
          onCheckedChange={include => toggle(search.rows.map(row => row.key), include)} />}
        <span>{summary}</span>
      </div>
      {groups.length > 0 && <ul className="quiz-search-replace-results">
        {groups.map(rows => {
          const record = rows[0].record;
          const keys = rows.map(row => row.key);
          const included = keys.filter(key => !excluded.has(key)).length;
          return <li key={String(record.question_no)}>
            <header>
              <ui.Checkbox ariaLabel={questionLabel.replace("{number}", String(record.question_no))}
                checked={included === keys.length} indeterminate={included > 0 && included < keys.length}
                onCheckedChange={include => toggle(keys, include)} />
              <strong>{questionLabel.replace("{number}", String(record.question_no))}</strong>
              <ui.Button variant="icon" color="neutral" icon={<ExternalLink size={15} />}
                title={text.openQuestion} aria-label={text.openQuestion}
                onClick={() => { setOpen(false); onOpenQuestion(record); }} />
            </header>
            {rows.map(row => <div key={row.key} className={`quiz-search-replace-row${excluded.has(row.key) ? " is-excluded" : ""}`}>
              <ui.Checkbox ariaLabel={row.label} checked={!excluded.has(row.key)}
                onCheckedChange={include => toggle([row.key], include)} />
              <div>
                <span className={`quiz-search-replace-field is-${row.stage}`}>
                  {row.stage === "dynamic" ? text.scopeDynamic : text.scopeStatic} · {row.label}
                  {row.hits.length > 1 && ` (${row.hits.length})`}
                </span>
                {row.hits.slice(0, MAX_HITS_SHOWN).map(hit => <Snippet key={hit.index} value={row.value} hit={hit} />)}
                {row.hits.length > MAX_HITS_SHOWN && <span className="quiz-search-replace-more">
                  {text.more.replace("{count}", String(row.hits.length - MAX_HITS_SHOWN))}
                </span>}
              </div>
            </div>)}
          </li>;
        })}
      </ul>}
    </ui.DialogFrame>}
  </>;
}

/** What the question panel shows while the Static search popover is open: the replaced question and the new text to mark. */
export type QuestionSearchPreview = { record: ContestQuizQuestionRecord; highlights: string[] };

/** Marks every occurrence of the given texts inside a container with the CSS Custom Highlight API (no DOM changes). */
export function useSearchHighlights(container: RefObject<HTMLElement | null>, terms: string[] | undefined) {
  useEffect(() => {
    const registry = (globalThis.CSS as unknown as { highlights?: Map<string, Highlight> } | undefined)?.highlights;
    const root = container.current;
    if (!registry || typeof Highlight === "undefined" || !root || !terms?.length) return;
    const name = "quiz-search-replace";
    const frame = requestAnimationFrame(() => {
      const ranges: Range[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const value = node.textContent ?? "";
        for (const term of terms) {
          for (let index = value.indexOf(term); index >= 0; index = value.indexOf(term, index + term.length)) {
            const range = new Range();
            range.setStart(node, index);
            range.setEnd(node, index + term.length);
            ranges.push(range);
          }
        }
      }
      registry.set(name, new Highlight(...ranges));
    });
    return () => {
      cancelAnimationFrame(frame);
      registry.delete(name);
    };
  }, [container, terms]);
}

function QuestionSearchReplaceForm({ text, record, options, update, scope, setScope, dirty, dirtyConfirm, saveMany, notify,
  onPreview, close }: {
  text: Text;
  record: ContestQuizQuestionRecord;
  options: Options;
  update(patch: Partial<Options>): void;
  scope: Record<Stage, boolean>;
  setScope(scope: Record<Stage, boolean>): void;
  dirty?: boolean;
  dirtyConfirm?: string;
  saveMany(records: ContestQuizQuestionRecord[]): Promise<ContestQuizQuestionRecord[]>;
  notify(title: string, description: string, error?: boolean): void;
  onPreview(preview: QuestionSearchPreview | null): void;
  close(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const search = useMemo(() => findRows([record], options, scope, text), [record, options, scope, text]);
  const matchCount = search.rows.reduce((total, row) => total + row.hits.length, 0);
  const dynamicCount = search.rows.filter(row => row.stage === "dynamic").reduce((total, row) => total + row.hits.length, 0);
  const preview = useMemo((): QuestionSearchPreview | null => {
    const staticRows = search.rows.filter(row => row.stage === "static");
    if (!staticRows.length) return null;
    const [next] = replacedRecords(staticRows, options);
    const highlights = [...new Set(staticRows.flatMap(row => row.hits.map(hit => hit.replacement)).filter(Boolean))];
    return next ? { record: next, highlights } : null;
  }, [search.rows, options]);
  useEffect(() => { onPreview(preview); }, [preview]);
  useEffect(() => () => onPreview(null), []);
  const apply = async () => {
    const records = replacedRecords(search.rows, options);
    if (!records.length || busy) return;
    if (dirty && dirtyConfirm && !window.confirm(dirtyConfirm)) return;
    setBusy(true);
    setError(null);
    try {
      await saveMany(records);
      notify(text.doneTitle, text.doneDescription.replace("{matches}", String(matchCount)).replace("{questions}", "1"));
      if (search.rows.some(row => row.stage === "dynamic")) reloadDynamicReviewEditors();
      close();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (event.metaKey || event.ctrlKey) void apply();
  };
  let summary: ReactNode = text.emptyQuestion;
  if (search.invalid) summary = <span className="is-error">{text.invalidPattern.replace("{error}", search.invalid)}</span>;
  else if (options.find) summary = matchCount
    ? `${text.questionSummary.replace("{matches}", String(matchCount))}${dynamicCount
      ? ` ${text.questionDynamicSummary.replace("{count}", String(dynamicCount))}` : ""}`
    : text.noMatches;
  return <div className="quiz-search-replace-popover">
    <label>
      <span>{text.find}</span>
      <SymbolInput autoFocus value={options.find} placeholder={text.findPlaceholder} onKeyDown={onKeyDown}
        onChange={find => update({ find })} />
    </label>
    <label>
      <span>{text.replace}</span>
      <SymbolInput value={options.replace} placeholder={text.replacePlaceholder} onKeyDown={onKeyDown}
        onChange={replace => update({ replace })} />
    </label>
    <div className="quiz-search-replace-options">
      <Option checked={options.matchCase} label={text.matchCase} onChange={matchCase => update({ matchCase })} />
      <Option checked={options.wholeWord} label={text.wholeWord} onChange={wholeWord => update({ wholeWord })} />
      <Option checked={options.regex} label={text.regex} onChange={regex => update({ regex })} />
      <Option checked={scope.static} label={text.scopeStatic} onChange={value => setScope({ ...scope, static: value })} />
      <Option checked={scope.dynamic} label={text.scopeDynamic} onChange={value => setScope({ ...scope, dynamic: value })} />
    </div>
    <p className="quiz-search-replace-summary">{summary}</p>
    {error && <p className="quiz-search-replace-summary"><span className="is-error">{error}</span></p>}
    <div className="quiz-search-replace-popover-actions">
      <ui.Button variant="outline" color="neutral" disabled={busy} onClick={close}>{text.cancel}</ui.Button>
      <ui.Button variant="solid" icon={<Replace size={15} />} loading={busy} disabled={!matchCount}
        onClick={() => void apply()}>{text.apply.replace("{count}", String(matchCount))}</ui.Button>
    </div>
  </div>;
}

// Keep the popover off the question panel so its in-place preview stays visible.
const avoidQuestionPanel = (trigger: HTMLElement) => trigger.closest(".quiz-review-panel");

/** Static question panel and Dynamic tab header action: find and replace in this one question only. */
export function QuestionSearchReplace({ locale, record, disabled, dirty, dirtyConfirm, saveMany, notify, onPreview }: {
  locale: AppSettings["locale"];
  record: ContestQuizQuestionRecord;
  disabled?: boolean;
  dirty?: boolean;
  dirtyConfirm?: string;
  saveMany(records: ContestQuizQuestionRecord[]): Promise<ContestQuizQuestionRecord[]>;
  notify(title: string, description: string, error?: boolean): void;
  onPreview(preview: QuestionSearchPreview | null): void;
}) {
  const text = copyFor(locale);
  const questionLabel = (locale === "vi" ? vi : en).quizCompare.questionLabel;
  const [options, setOptions] = useState<Options>({ find: "", replace: "", matchCase: true, wholeWord: false, regex: false });
  const [scope, setScope] = useState<Record<Stage, boolean>>({ static: true, dynamic: true });
  const label = text.titleQuestion.replace("{question}", questionLabel.replace("{number}", String(record.question_no)));
  return <ui.Popover label={label} width={400} className="quiz-search-replace-popover-frame" avoid={avoidQuestionPanel} persistent trigger={props =>
    <ui.Button {...props} variant="icon" icon={<Replace size={16} />} title={text.buttonQuestion}
      aria-label={text.buttonQuestion} disabled={disabled} />
  }>{({ close }) => <QuestionSearchReplaceForm text={text} record={record} options={options}
    update={patch => setOptions(current => ({ ...current, ...patch }))} scope={scope} setScope={setScope}
    dirty={dirty} dirtyConfirm={dirtyConfirm} saveMany={saveMany} notify={notify} onPreview={onPreview} close={() => close(true)} />}</ui.Popover>;
}
