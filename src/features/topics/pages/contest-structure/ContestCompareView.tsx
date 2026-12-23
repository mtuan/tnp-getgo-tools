import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { CopyX, X } from "lucide-react";
import * as ui from "../../../../shared/ui";
import { pairKey } from "../../domain/contest-coverage";
import { matrixBadges, type MatrixCell } from "../../domain/contest-matrix";
import { errorText, fill, type CoverageCopy } from "../quiz-manager/contest-coverage-copy";
import type { StructureCopy } from "./StructureSourcesDialog";
import type en from "../../../../shared/localization/en.json";
import { CellItemPreview, cellItems, itemHeading, itemTooltip, useCellItemActions, type CellItem, type ItemView } from "./contest-cell-items";
import { useFillHeight } from "./useFillHeight";
import { badgeText } from "./ContestMatrixGrid";

type Actions = ReturnType<typeof useCellItemActions>;

/** An item's country or region as saved: a copy's facts, a quiz's own (not the default region coverage gives it). */
const itemRegion = (item: CellItem) => (item.kind === "file" ? item.file.facts.region : item.quiz.storedRegion) ?? "";
/** Sets an item's region: a quiz's in its manifest, a copy's in its facts; `custom`, typed in rather than picked. */
export type SetRegion = (item: CellItem, region: string, custom: boolean) => Promise<void>;

/**
 * One column: an item as the side panel shows it, with its own quiz/PDF switch, its country or region (shown at once,
 * saved in the background), and marking it a copy of another column (a PDF of a quiz: also taking its region).
 */
function CompareColumn({ item, others, regions, slot, copy, coverage, sourceCopy, actions, onMark, onRegion }: {
  item: CellItem; others: CellItem[]; regions: string[]; slot: string; copy: StructureCopy; coverage: CoverageCopy; sourceCopy: typeof en.sourceSites;
  actions: Actions; onMark?(item: string, keep: string | null): Promise<void>; onRegion?: SetRegion;
}) {
  const text = copy.matrix;
  const toast = ui.useToast();
  const [view, setView] = useState<ItemView>("quiz");
  const saved = itemRegion(item);
  const [region, setRegion] = useState(saved);
  useEffect(() => setRegion(saved), [saved]);
  const failed = (cause: unknown) => toast.show({ title: text.unmarkFailed, description: errorText(cause), variant: "error" });
  const mark = (keep: string) => void onMark?.(item.key, keep).catch(failed);
  const pick = (next: string, custom: boolean) => {
    setRegion(next);
    void onRegion?.(item, next, custom).catch(cause => { setRegion(saved); failed(cause); });
  };
  // A PDF that is a converted quiz's paper: mark it, and give the quiz this PDF's region, in one go (when they differ).
  const markItems: ui.ActionMenuItem[] = [
    { id: "heading", type: "label", label: text.compare.markCopyHeading },
    ...others.flatMap(other => [
      { id: other.key, label: itemHeading(other, coverage), description: other.label, onSelect: () => mark(other.key) },
      ...item.kind === "file" && other.kind === "quiz" && region && region !== itemRegion(other) && onRegion && onMark ? [{
        id: `${other.key}|region`, label: fill(text.compare.duplicateWithRegion, { item: itemHeading(other, coverage), region }),
        // Both or neither: when marking fails, the quiz gets its region back.
        onSelect: () => void onRegion(other, region, false).then(() => onMark(item.key, other.key).catch(async cause => {
          await onRegion(other, itemRegion(other), false).catch(() => undefined);
          throw cause;
        })).catch(failed),
      }] : [],
    ]),
  ];
  const options = [...new Set([region, ...regions].filter(Boolean))].map(value => ({ value, label: value }));
  return <section className="source-file-panel contest-cell-panel contest-compare-column" aria-label={item.label}>
    <header>
      <div className="source-file-panel-title"><strong title={[item.label, itemTooltip(item, slot)].join("\n")}>{itemHeading(item, coverage)}</strong></div>
      <div className="source-file-panel-actions">
        {onRegion && (item.kind === "file" || item.quiz.manifestPath) && <ui.ComboSelect className="contest-compare-region" value={region || undefined}
          options={options} placeholder={text.compare.region} ariaLabel={text.compare.region} title={text.compare.region}
          customLabel={text.compare.regionCustom} customPlaceholder={text.compare.region} onValueChange={pick} />}
        {actions.itemActions(item, view, setView)}
        {/* Mark it a copy of another column (undo is in the cell's panel: a marked one has no badge). */}
        {onMark && others.length > 0 && <ui.ActionMenu label={text.compare.markCopy} triggerIcon={<CopyX size={16} />} menuClassName="contest-compare-mark-menu" focusFirstOnClick={false} items={markItems} />}
      </div>
    </header>
    <div className="source-file-panel-pdf"><CellItemPreview item={item} view={view} copy={text} sourceCopy={sourceCopy} /></div>
  </section>;
}

/**
 * The cell's quizzes and copies side by side, in place of the table: the ones chosen above (all but the marked
 * duplicates at first), each as the side panel shows it. One to three share the width; more scroll sideways.
 * A column can be marked a duplicate of another; "keep all" marks every chosen pair as different papers.
 */
export function ContestCompareView({ cell, slot, topicId, folder, copy, coverage, sourceCopy, regions, selected, onSelect, onNavigate, onMark, onDistinct, onRegion, onConverting, onClose }: {
  cell: MatrixCell; slot: string; topicId?: string; folder: string; copy: StructureCopy; coverage: CoverageCopy; sourceCopy: typeof en.sourceSites;
  /** The keys chosen (from the route); none named means the default. */
  selected?: string[]; onSelect(keys: string[]): void;
  onNavigate(route: string): void;
  onMark?(item: string, keep: string | null): Promise<void>;
  onDistinct?(a: string, b: string, distinct: boolean): Promise<void>;
  /** The contest's countries and regions, to pick from; and saving one. */
  regions: string[]; onRegion?: SetRegion;
  onConverting(jobIds: string[]): void;
  onClose(): void;
}) {
  const text = copy.matrix.compare;
  const toast = ui.useToast();
  const actions = useCellItemActions({ cell, folder, topicId, copy, coverage, onNavigate, onConverting });
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const height = useFillHeight(root);
  // Exactly the cell's badges: one option and one column each, shown as clicking that badge shows it.
  const panelItems = cellItems(cell, copy.matrix);
  // In the order first shown: a new region re-sorts the cell's badges, but the columns stay where they are.
  const order = useRef<string[]>([]);
  const found = matrixBadges(cell).flatMap(badge => panelItems.filter(item => item.key === badge.item).map(item => ({ badge, item })));
  order.current = [...order.current, ...found.map(entry => entry.item.key).filter(key => !order.current.includes(key))];
  const badges = [...found].sort((a, b) => order.current.indexOf(a.item.key) - order.current.indexOf(b.item.key));
  const all = badges.map(entry => entry.item);
  const value = selected?.filter(key => all.some(item => item.key === key)) ?? all.map(item => item.key);
  const shown = all.filter(item => value.includes(item.key));
  // Every pair of the chosen ones; "keep all" checks them all as different papers, or undoes that.
  const pairs = shown.flatMap((a, index) => shown.slice(index + 1).map(b => [a.key, b.key] as const));
  const checked = new Set(cell.distinct.map(pair => pairKey(...pair)));
  const allChecked = pairs.length > 0 && pairs.every(([a, b]) => checked.has(pairKey(a, b)));
  const keepAll = async () => {
    setBusy(true);
    try { for (const [a, b] of pairs) if (checked.has(pairKey(a, b)) === allChecked) await onDistinct!(a, b, !allChecked); }
    catch (cause) { toast.show({ title: copy.matrix.unmarkFailed, description: errorText(cause), variant: "error" }); }
    finally { setBusy(false); }
  };
  // The choice and "keep all" are page actions: in the page header (the breadcrumb's row), else above the columns.
  const [headerHost, setHeaderHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setHeaderHost(document.querySelector<HTMLElement>(".ui-page-header-actions")), []);
  const tools = <>
    <ui.MultiSelect className="contest-compare-pick" ariaLabel={text.pick} placeholder={text.pick} presentation="text" value={value}
      valueText={fill(text.picked, { count: value.length, total: all.length })}
      options={badges.map(({ badge, item }) => ({ value: item.key,
        label: <span className="contest-compare-option">{badgeText(badge, copy.matrix)}<small>{itemHeading(item, coverage)}</small></span> }))}
      onValueChange={onSelect} />
    {onDistinct && pairs.length > 0 && <ui.Button variant="outline" disabled={busy} title={allChecked ? text.keepBothUndoHint : text.keepAllHint}
      onClick={() => void keepAll()}>{allChecked ? text.keepBothUndo : text.keepAll}</ui.Button>}
    <ui.Button variant="icon" icon={<X />} aria-label={text.close} title={text.close} onClick={onClose} />
  </>;
  return <div ref={root} className="contest-compare-view" style={height ? { height } : undefined}>
    {headerHost ? createPortal(tools, headerHost) : <header className="contest-compare-toolbar">{tools}</header>}
    {shown.length ? <div className="contest-compare-columns" style={{ "--compare-count": shown.length } as CSSProperties} data-many={shown.length > 3 || undefined}>
      {shown.map(item => <CompareColumn key={item.key} item={item} others={shown.filter(other => other.key !== item.key)} regions={regions} onRegion={onRegion} 
        slot={slot} copy={copy} coverage={coverage} sourceCopy={sourceCopy} actions={actions} onMark={onMark} />)}
    </div> : <ui.EmptyState scope="section" title={text.none} />}
  </div>;
}
