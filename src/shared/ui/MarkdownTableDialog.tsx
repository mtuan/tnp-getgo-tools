import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type PointerEvent, type FormEvent, type ReactNode } from "react";
import { Columns3, Eraser, Merge, Redo2, Rows3, Split, Trash2, Undo2 } from "lucide-react";
import * as ui from "./index";
import { MathText } from "./MathText";
import {
  appendTableColumn, appendTableRow, clearTableCells, coveredTableCells, deleteTableAxis, mergeTableCells, mergeTableColumns,
  serializeEditableMarkdownTable, splitTableCell, tableColumnLabel, writeTableCells,
  type MarkdownTable, type TablePosition,
} from "./markdown-table-editor-model";
import type en from "../localization/en.json";

type Copy = typeof en.markdownTableEditor;
type Selection = { kind: "cell" | "row" | "column"; start: TablePosition; end: TablePosition };
type Edit = { position: TablePosition; text: string; layout: { width: number; columns: number[] } | null };
type History = { past: MarkdownTable[]; table: MarkdownTable; future: MarkdownTable[] };
const sameCell = (left: TablePosition, right: TablePosition) => left.row === right.row && left.column === right.column;
const keyOf = ({ row, column }: TablePosition) => `${row}:${column}`;
const indexRange = (a: number, b: number) =>
  Array.from({ length: Math.abs(b - a) + 1 }, (_, index) => Math.min(a, b) + index);

function selectionBounds(table: MarkdownTable, selection: Selection) {
  const rows = selection.kind === "column" ? table.rows.map((_, index) => index)
    : indexRange(selection.start.row, selection.end.row).filter(row => row < table.rows.length);
  const columns = selection.kind === "row" ? table.separators.map((_, index) => index)
    : indexRange(selection.start.column, selection.end.column).filter(col => col < table.separators.length);
  return { rows, columns };
}

function CellEditor({ label, value, showPreview, onChange, onFinish, onCancel }: {
  label: string;
  value: string;
  showPreview: boolean;
  onChange(value: string): void;
  onFinish(delta?: TablePosition): void;
  onCancel(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const field = ref.current!;
    field.textContent = value;
    field.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(field);
    range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, []);
  return <div ref={ref} className="markdown-table-cell-edit" data-preview={showPreview || undefined} role="textbox" aria-label={label}
    aria-multiline="true" contentEditable="plaintext-only"
    onInput={event => onChange(event.currentTarget.innerText)}
    onBlur={() => onFinish()}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      } else if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) {
        event.preventDefault();
        event.stopPropagation();
        onFinish(event.key === "Tab" ? { row: 0, column: event.shiftKey ? -1 : 1 } : { row: 1, column: 0 });
      }
    }}
  />;
}

export function MarkdownTableDialog({ copy, initial, renderAssetImage, onClose, onSave, onDelete }: {
  copy: Copy;
  initial: MarkdownTable;
  renderAssetImage?: (reference: string, alt: string) => ReactNode;
  onClose(): void;
  onSave(markdown: string): void;
  /** Shows Delete at the bottom left, to remove the table from the text. */
  onDelete?(): void;
}) {
  const [history, setHistory] = useState<History>({ past: [], table: initial, future: [] });
  const { table } = history;
  const [selection, setSelection] = useState<Selection | null>(null);
  const [active, setActive] = useState<TablePosition>({ row: 0, column: 0 });
  const [editing, setEditing] = useState<Edit | null>(null);
  const edit = useRef<Edit | null>(null);
  const pointer = useRef<{ kind: Selection["kind"]; start: TablePosition; moved: boolean } | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const dragFrame = useRef<number | null>(null);
  const dragPoint = useRef<{ x: number; y: number } | null>(null);
  const grid = useRef<HTMLTableElement>(null);
  useEffect(() => {
    const stop = () => {
      pointer.current = null;
      dragPoint.current = null;
      if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current);
      dragFrame.current = null;
    };
    // A click follows pointerup. Keep the drag marker until the click has been handled.
    const release = () => window.setTimeout(stop, 0);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", stop);
      stop();
    };
  }, []);

  const covered = coveredTableCells(table);
  const bounds = selection ? selectionBounds(table, selection) : { rows: [], columns: [] };
  const selected = bounds.rows.flatMap(row => bounds.columns.map(column => ({ row, column })));
  const selectedKeys = new Set(selected.map(keyOf));
  const mergingColumns = selection?.kind === "column";
  const mergeLabel = mergingColumns ? copy.mergeColumns : copy.merge;
  const merged = mergingColumns ? mergeTableColumns(table, bounds.columns) : mergeTableCells(table, selected);
  const deleteKind = selection?.kind === "row" || selection?.kind === "column" ? selection.kind : undefined;
  const deleteLabel = deleteKind === "row" ? copy.deleteRows : deleteKind === "column" ? copy.deleteColumns : copy.deleteSelection;
  const canDelete = deleteKind === "row" ? bounds.rows.length > 0 && bounds.rows.length < table.rows.length
    : deleteKind === "column" && bounds.columns.length > 0 && bounds.columns.length < table.separators.length;
  const splitTargets = selected.filter(position => {
    if (covered.has(keyOf(position))) return false;
    const cell = table.rows[position.row][position.column];
    return cell.rowSpan > 1 || cell.colSpan > 1;
  });
  const cellAt = (position: TablePosition) => table.rows[position.row]?.[position.column];
  const update = (change: (current: MarkdownTable) => MarkdownTable) => setHistory(current => {
    const next = change(current.table);
    return next === current.table ? current : { past: [...current.past, current.table], table: next, future: [] };
  });
  const move = (position: TablePosition, extend = false) => {
    const target = { row: Math.max(0, Math.min(table.rows.length, position.row)),
      column: Math.max(0, Math.min(table.separators.length, position.column)) };
    if (covered.has(keyOf(target))) return;
    setActive(target);
    const start = extend ? (selection?.kind === "cell" ? selection.start : active) : target;
    setSelection({ kind: "cell", start, end: target });
    requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(
      `[data-cell-row="${target.row}"][data-cell-column="${target.column}"]`,
    )?.focus());
  };
  const write = ({ position, text }: Edit) => update(current =>
    (current.rows[position.row]?.[position.column]?.text ?? "") === text ? current
      : writeTableCells(current, position, [[text]]));
  const setEdit = (next: Edit | null) => { edit.current = next; setEditing(next); };
  const finishEdit = (delta?: TablePosition, cancel = false) => {
    const current = edit.current;
    if (!current) return;
    setEdit(null);
    if (!cancel) write(current);
    if (delta) move({ row: current.position.row + delta.row, column: current.position.column + delta.column });
    else if (cancel) move(current.position);
  };
  const startEdit = (position: TablePosition, text = cellAt(position)?.text ?? "") => {
    setActive(position);
    setSelection({ kind: "cell", start: position, end: position });
    const element = grid.current;
    const columns = element?.tHead?.rows[0]?.cells;
    const layout = element && columns ? {
      width: element.getBoundingClientRect().width,
      columns: Array.from(columns, cell => cell.getBoundingClientRect().width),
    } : null;
    setEdit({ position, text, layout });
  };
  const undoRedo = (redo: boolean) => {
    setHistory(current => {
      const from = redo ? current.future : current.past;
      const next = from.at(-1);
      if (!next) return current;
      return redo
        ? { past: [...current.past, current.table], table: next, future: from.slice(0, -1) }
        : { past: from.slice(0, -1), table: next, future: [...current.future, current.table] };
    });
    setSelection(null);
    setActive({ row: 0, column: 0 });
  };
  const begin = (event: PointerEvent, kind: Selection["kind"], position: TablePosition) => {
    if (event.button !== 0 || (edit.current && kind === "cell" && sameCell(edit.current.position, position))) return;
    finishEdit();
    if (event.pointerType === "mouse") event.preventDefault();
    const start = event.shiftKey && selection?.kind === kind ? selection.start : position;
    pointer.current = { kind, start, moved: event.shiftKey };
    setSelection({ kind, start, end: position });
    if (kind === "cell") setActive(position);
  };
  const extendTo = (kind: Selection["kind"], position: TablePosition) => {
    const current = pointer.current;
    if (!current || current.kind !== kind || sameCell(current.start, position) && !current.moved) return;
    current.moved = true;
    setSelection({ kind, start: current.start, end: position });
  };
  const extend = (event: PointerEvent, kind: Selection["kind"], position: TablePosition) => {
    if (event.buttons === 1) extendTo(kind, position);
  };
  const scrollWhileDragging = (event: PointerEvent) => {
    if (!pointer.current || event.buttons !== 1 || event.pointerType !== "mouse") return;
    dragPoint.current = { x: event.clientX, y: event.clientY };
    const tick = () => {
      dragFrame.current = null;
      const host = scroll.current, point = dragPoint.current, current = pointer.current;
      if (!host || !point || !current) return;
      const rect = host.getBoundingClientRect();
      const speed = (value: number, start: number, end: number) =>
        value < start + 24 ? -8 : value > end - 24 ? 8 : 0;
      const x = current.kind === "row" ? 0 : speed(point.x, rect.left, rect.right);
      const y = current.kind === "column" ? 0 : speed(point.y, rect.top, rect.bottom);
      const left = host.scrollLeft, top = host.scrollTop;
      if (!x && !y) return;
      host.scrollBy(x, y);
      if (left === host.scrollLeft && top === host.scrollTop) return;
      const target = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>("[data-select-kind]");
      if (target && host.contains(target) && target.dataset.selectKind === current.kind)
        extendTo(current.kind, { row: Number(target.dataset.selectRow), column: Number(target.dataset.selectColumn) });
      dragFrame.current = requestAnimationFrame(tick);
    };
    if (dragFrame.current === null) dragFrame.current = requestAnimationFrame(tick);
  };
  const selectHeader = (kind: "row" | "column", position: TablePosition, shift: boolean) => {
    if (pointer.current?.moved) return;
    setSelection({ kind, start: shift && selection?.kind === kind ? selection.start : position, end: position });
  };
  const deleteAxis = (axis: "row" | "column") => {
    const indices = axis === "row" ? bounds.rows : bounds.columns;
    update(current => deleteTableAxis(current, axis, indices));
    setSelection(null);
    setActive({ row: 0, column: 0 });
  };
  const onGridKeyDown = (event: KeyboardEvent) => {
    // While a cell is editing, its local text undo and selection stay native.
    if (edit.current || !grid.current?.contains(event.target as Node)) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
      event.preventDefault(); undoRedo(event.shiftKey); return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "y") {
      event.preventDefault(); undoRedo(true); return;
    }
    if (!(event.target instanceof HTMLElement) || event.target.dataset.cellRow === undefined) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault(); update(current => clearTableCells(current, selected.length ? selected : [active])); return;
    }
    const directions: Record<string, TablePosition> = {
      ArrowUp: { row: -1, column: 0 }, ArrowDown: { row: 1, column: 0 },
      ArrowLeft: { row: 0, column: -1 }, ArrowRight: { row: 0, column: 1 },
    };
    const direction = directions[event.key];
    if (direction) {
      event.preventDefault();
      const origin = event.shiftKey && selection?.kind === "cell" ? selection.end : active;
      let next = { row: origin.row + direction.row, column: origin.column + direction.column };
      while (covered.has(keyOf(next))) next = { row: next.row + direction.row, column: next.column + direction.column };
      move(next, event.shiftKey);
    } else if (event.key === "Enter" || event.key === "F2") {
      event.preventDefault(); event.stopPropagation(); startEdit(active);
    } else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault(); startEdit(active, event.key);
    }
  };
  const copyCells = (event: ClipboardEvent) => {
    if (edit.current || !bounds.rows.length || !bounds.columns.length) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", bounds.rows.map(row =>
      bounds.columns.map(column => table.rows[row][column].text.replace(/\n/g, " ")).join("\t")).join("\n"));
  };
  const pasteCells = (event: ClipboardEvent) => {
    const pasted = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    if (!pasted || (edit.current && !pasted.includes("\t"))) return;
    event.preventDefault();
    const start = edit.current?.position ?? active;
    const values = pasted.replace(/\n$/, "").split("\n").map(row => row.split("\t"));
    setEdit(null);
    update(current => writeTableCells(current, start, values));
    move(start);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const pending = edit.current;
    const next = pending && pending.text !== (cellAt(pending.position)?.text ?? "")
      ? writeTableCells(table, pending.position, [[pending.text]]) : table;
    onSave(serializeEditableMarkdownTable(next));
  };

  return <ui.DialogFrame title={copy.edit} presentation="modal" className="markdown-table-editor-dialog"
    busy={false} error={null} onClose={onClose} submitLabel={copy.apply} cancelLabel={copy.cancel} onSubmit={submit}
    onDelete={onDelete && (async () => onDelete())} deleteLabel={copy.delete}
    deleteConfirmText={copy.deleteConfirm} deleteConfirmLabel={copy.deleteConfirmAction}>
    <ui.ControlGroup className="markdown-table-editor-actions" role="group" aria-label={copy.tools}>
      <ui.Button variant="icon" color="neutral" icon={<Undo2 size={16} />} aria-label={copy.undo} title={copy.undo} disabled={!history.past.length} onClick={() => undoRedo(false)} />
      <ui.Button variant="icon" color="neutral" icon={<Redo2 size={16} />} aria-label={copy.redo} title={copy.redo} disabled={!history.future.length} onClick={() => undoRedo(true)} />
      <ui.Button variant="icon" color="neutral" icon={<Rows3 size={15} />} aria-label={copy.addRow} title={copy.addRow}
        onClick={() => update(appendTableRow)} />
      <ui.Button variant="icon" color="neutral" icon={<Columns3 size={15} />} aria-label={copy.addColumn} title={copy.addColumn}
        onClick={() => update(appendTableColumn)} />
      <ui.Button variant="icon" color="neutral" icon={<Merge size={15} />} aria-label={mergeLabel} title={mergeLabel}
        disabled={!merged} onClick={() => {
          if (!merged) return;
          update(() => merged);
          setSelection(null);
          if (mergingColumns) setActive({ row: 0, column: bounds.columns[0] });
        }} />
      <ui.Button variant="icon" color="neutral" icon={<Split size={15} />} aria-label={copy.split} title={copy.split}
        disabled={!splitTargets.length} onClick={() => update(current => splitTargets.reduce(splitTableCell, current))} />
      <ui.Button variant="icon" color="danger" icon={<Trash2 size={15} />} aria-label={deleteLabel} title={deleteLabel}
        disabled={!canDelete} onClick={() => { if (deleteKind) deleteAxis(deleteKind); }} />
      <ui.Button variant="icon" color="neutral" icon={<Eraser size={16} />} aria-label={copy.clear} title={copy.clear}
        disabled={!selected.length} onClick={() => update(current => clearTableCells(current, selected))} />
    </ui.ControlGroup>
    <div className="markdown-table-editor-scroll" ref={scroll} onPointerMove={scrollWhileDragging}>
      <table ref={grid} className="markdown-table-editor-grid question-surface" role="grid" aria-label={copy.edit} aria-multiselectable="true"
        style={editing?.layout ? { width: editing.layout.width, tableLayout: "fixed" } : undefined}
        onKeyDown={onGridKeyDown} onCopy={copyCells} onPaste={pasteCells}>
        <colgroup>{Array.from({ length: table.separators.length + 2 }, (_, index) =>
          <col key={index} style={editing?.layout ? { width: editing.layout.columns[index] } : undefined} />)}
        </colgroup>
        <thead><tr><th aria-hidden="true" className="markdown-table-editor-corner" />
          {Array.from({ length: table.separators.length + 1 }, (_, column) => {
            const extra = column === table.separators.length;
            const position = { row: 0, column };
            const name = tableColumnLabel(column);
            const picked = selection?.kind === "column" && bounds.columns.includes(column);
            return <th key={column} scope="col" data-selected={picked || undefined} data-extra={extra || undefined}
              data-select-kind={extra ? undefined : "column"} data-select-row={0} data-select-column={column}>
              {extra ? <span aria-hidden="true">{name}</span> : <ui.Button variant="text" color="neutral" aria-pressed={picked}
                aria-label={copy.column.replace("{column}", name)}
                onPointerDown={event => begin(event, "column", position)} onPointerEnter={event => extend(event, "column", position)}
                onClick={event => selectHeader("column", position, event.shiftKey)}>{name}</ui.Button>}
            </th>;
          })}
        </tr></thead>
        <tbody>{Array.from({ length: table.rows.length + 1 }, (_, row) => {
          const newRow = row === table.rows.length;
          const rowPosition = { row, column: 0 };
          const picked = selection?.kind === "row" && bounds.rows.includes(row);
          return <tr key={row}>
            <th scope="row" data-selected={picked || undefined} data-extra={newRow || undefined}
              data-select-kind={newRow ? undefined : "row"} data-select-row={row} data-select-column={0}>
              {newRow ? <span aria-hidden="true">{row + 1}</span> : <ui.Button variant="text" color="neutral" aria-pressed={picked}
                aria-label={copy.row.replace("{row}", String(row + 1))}
                onPointerDown={event => begin(event, "row", rowPosition)} onPointerEnter={event => extend(event, "row", rowPosition)}
                onClick={event => selectHeader("row", rowPosition, event.shiftKey)}>{row + 1}</ui.Button>}
            </th>
            {Array.from({ length: table.separators.length + 1 }, (_, column) => {
              const position = { row, column };
              const key = keyOf(position);
              if (covered.has(key)) return null;
              const cell = cellAt(position);
              const label = copy.cell.replace("{row}", String(row + 1)).replace("{column}", tableColumnLabel(column));
              const isEditing = editing && sameCell(editing.position, position);
              const previewVisible = !isEditing || editing.text === (cell?.text ?? "");
              return <td key={column} role="gridcell" tabIndex={sameCell(active, position) ? 0 : -1}
                aria-label={label} aria-selected={selectedKeys.has(key)}
                rowSpan={cell?.rowSpan} colSpan={cell?.colSpan}
                data-cell-row={row} data-cell-column={column} data-extra={!cell || undefined}
                data-select-kind="cell" data-select-row={row} data-select-column={column}
                data-header={table.header && row === 0 || undefined} data-editing={isEditing || undefined}
                onPointerDown={event => begin(event, "cell", position)}
                onPointerEnter={event => extend(event, "cell", position)}
                onClick={event => { if (!event.shiftKey && !pointer.current?.moved && !isEditing) startEdit(position); }}>
                <div className="markdown-table-cell-content">
                  {cell?.text && <div className="markdown-table-cell-preview" data-hidden={!previewVisible || undefined} aria-hidden={isEditing || undefined}>
                    <MathText value={cell.text} markdown renderAssetImage={renderAssetImage} />
                  </div>}
                  {isEditing && <CellEditor label={label} value={editing.text} showPreview={previewVisible}
                    onChange={text => setEdit({ ...editing, text })} onFinish={finishEdit} onCancel={() => finishEdit(undefined, true)} />}
                </div>
              </td>;
            })}
          </tr>;
        })}</tbody>
      </table>
    </div>
  </ui.DialogFrame>;
}
