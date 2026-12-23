import { memo, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { readPreference, writePreference } from "./preferences";
import { EmptyState } from "./EmptyState";
import { Skeleton } from "./Skeleton";
import { DataTableGroupRow, groupDataRows, type DataRowGroup } from "./DataTableGroups";
import { DataTableFilterRow, filterDataRows, type DataColumnFilter, type DataTableFilterValues } from "./DataTableFilters";
import { compareSortValues } from "./data-table-sort";

export interface DataColumn<T> {
  key: string;
  title: ReactNode;
  width?: string | number;
  align?: "left" | "center" | "right";
  className?: string;
  role?: "actions";
  render(row: T, index: number): ReactNode;
  /** What the column sorts by. A row with `undefined` (nothing to sort by) stays last in both directions. */
  sortValue?(row: T): string | number | undefined;
  /** Gives the column a control in the table's filter row (shown when any column has one). */
  filter?: DataColumnFilter<T>;
  /**
   * Header groups above this column, outermost first ("Main round" › "Grade 4"). Neighbouring columns with the
   * same group keys share one header cell spanning them; a column with fewer groups spans the rows below its own.
   */
  groups?: Array<{ key: string; title: ReactNode }>;
}

/** One header row: its cells, each spanning columns and rows. A leaf cell carries its column. */
type HeaderCell<T> = { key: string; title: ReactNode; colSpan: number; rowSpan: number; column?: DataColumn<T> };

/** The header rows of columns that may be grouped: group cells span their columns, leaf cells the rows below. */
export function dataTableHeaderRows<T>(columns: DataColumn<T>[]): HeaderCell<T>[][] {
  const depth = Math.max(0, ...columns.map(column => column.groups?.length ?? 0));
  const rows: HeaderCell<T>[][] = Array.from({ length: depth + 1 }, () => []);
  for (let level = 0; level <= depth; level += 1) {
    columns.forEach((column, index) => {
      const groups = column.groups ?? [];
      if (level === groups.length) rows[level].push({ key: column.key, title: column.title, colSpan: 1, rowSpan: depth - level + 1, column });
      if (level >= groups.length) return;
      const path = groups.slice(0, level + 1).map(group => group.key).join("\u0000");
      const previous = columns[index - 1]?.groups;
      const last = rows[level][rows[level].length - 1];
      if (previous && previous.length > level && previous.slice(0, level + 1).map(group => group.key).join("\u0000") === path && last && !last.column) last.colSpan += 1;
      else rows[level].push({ key: `group:${path}:${index}`, title: groups[level].title, colSpan: 1, rowSpan: 1 });
    });
  }
  return rows.filter(row => row.length);
}

export interface DataTableProps<T> {
  rows: T[];
  columns: DataColumn<T>[];
  rowKey(row: T, index: number): string;
  ariaLabel: string;
  emptyText?: string;
  emptyDescription?: ReactNode;
  emptyScope?: "page" | "section";
  footer?: ReactNode;
  onRowClick?(row: T, index: number): void;
  onRowMove?(fromIndex: number, toIndex: number): void;
  selectedRowIndex?: number;
  selectedRowKey?: string;
  defaultSort?: { key: string; direction?: "asc" | "desc" };
  sortLocale?: string;
  horizontalScroll?: boolean;
  stickyActions?: boolean;
  /** The owning panel provides the outer border, radius, and clipping. */
  embedded?: boolean;
  preferenceKey?: string;
  /**
   * While the rows load, the table keeps its columns and shows this many skeleton rows (`true`: 6), so nothing
   * shifts when the rows arrive. Give `loadingLabel` to announce what is loading.
   */
  loading?: boolean | number;
  loadingLabel?: string;
  /** Shown in the table when the filter row leaves no rows. */
  filterEmptyText?: string;
  /** The "any value" choice of list filters. */
  filterAllLabel?: string;
  /** Rows that belong together, kept under a header row that folds them. */
  rowGroup?: DataRowGroup<T>;
  /** The group toggle's accessible name. */
  groupToggleLabel?: string;
  /** Whether the filter row's values are kept under `preferenceKey` for next time (the sort always is). */
  rememberFilters?: boolean;
  /** Told the filter row's values, at first and on each change (to lock a filtered column's edits, say). */
  onFiltersChange?(values: DataTableFilterValues): void;
  /**
   * For long tables whose columns are made on every draw: a value that changes (by identity) whenever what the
   * columns draw changes for every row, and `rowVersion` for what changes one row's cells besides the row itself.
   * A click then draws again only the rows it changes (the one selected, say), not the whole table.
   */
  columnsVersion?: unknown;
  rowVersion?(row: T): string;
}

function columnClassName<T>(column: DataColumn<T>): string | undefined {
  return [column.role === "actions" && "ui-data-table-actions-column", column.className]
    .filter(Boolean)
    .join(" ") || undefined;
}

export function DataTableHeader<T>({ columns, renderTitle }: { columns: DataColumn<T>[]; renderTitle?(column: DataColumn<T>): ReactNode }) {
  return <>{dataTableHeaderRows(columns).map((row, rowIndex) => <tr key={rowIndex}>{row.map(cell => cell.column
    ? <th className={columnClassName(cell.column)} style={{ width: cell.column.width, textAlign: cell.column.align }} key={cell.key}
      rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}>{renderTitle ? renderTitle(cell.column) : cell.title}</th>
    : <th className="ui-data-table-group" colSpan={cell.colSpan > 1 ? cell.colSpan : undefined} scope="colgroup" key={cell.key}>{cell.title}</th>)}</tr>)}</>;
}

export function DataTableColumns<T>({ columns }: { columns: DataColumn<T>[] }) {
  return <colgroup>{columns.map((column) => <col key={column.key} style={{ width: column.width }} />)}</colgroup>;
}

export function DataTableCells<T>({ columns, row, index }: { columns: DataColumn<T>[]; row: T; index: number }) {
  return <>{columns.map((column) => <td className={columnClassName(column)} style={{ textAlign: column.align }} key={column.key}>{column.render(row, index)}</td>)}</>;
}

/** A row's handlers, the same functions on every draw (each told the row's index), so a row that did not change is not drawn again. */
interface RowHandlers<T> {
  click(row: T, index: number): void;
  dragStart(index: number, event: DragEvent<HTMLTableRowElement>): void;
  dragOver(index: number, event: DragEvent<HTMLTableRowElement>): void;
  drop(index: number, event: DragEvent<HTMLTableRowElement>): void;
  dragEnd(): void;
}

interface TableRowProps<T> {
  row: T; index: number; currentRowKey: string; columns: DataColumn<T>[];
  clickable: boolean; reorderable: boolean; selected: boolean; dragging: boolean; dragOver: boolean; grouped?: boolean;
  handlers: RowHandlers<T>;
  /** With `columnsVersion`, the row is drawn again only when it, these versions or its state change (see DataTableProps). */
  columnsVersion?: unknown; rowVersion?: string;
}
function DataTableRowInner<T>({ row, index, currentRowKey, columns, clickable, reorderable, selected, dragging, dragOver, grouped, handlers }: TableRowProps<T>) {
  // A row selected from outside (a link to it) is scrolled into view; one already in view stays put.
  const element = useRef<HTMLTableRowElement>(null);
  useEffect(() => { if (selected) element.current?.scrollIntoView({ block: "nearest" }); }, [selected]);
  return <tr ref={element} draggable={reorderable} className={[clickable && "clickable", reorderable && "reorderable", selected && "is-selected", dragging && "dragging", dragOver && "drag-over", grouped && "is-grouped"].filter(Boolean).join(" ")}
    onClick={clickable ? () => handlers.click(row, index) : undefined} onDragStart={reorderable ? event => handlers.dragStart(index, event) : undefined}
    onDragOver={reorderable ? event => handlers.dragOver(index, event) : undefined} onDrop={reorderable ? event => handlers.drop(index, event) : undefined}
    onDragEnd={reorderable ? handlers.dragEnd : undefined} data-row-key={currentRowKey}>
    {columns.map((column) => <td className={columnClassName(column)} style={{ textAlign: column.align }} key={column.key}>{column.render(row, index)}</td>)}
  </tr>;
}
const sameRow = <T,>(a: TableRowProps<T>, b: TableRowProps<T>) => a.row === b.row && a.index === b.index && a.currentRowKey === b.currentRowKey
  && a.clickable === b.clickable && a.reorderable === b.reorderable && a.selected === b.selected && a.dragging === b.dragging
  && a.dragOver === b.dragOver && a.grouped === b.grouped && a.handlers === b.handlers
  // Columns are usually made again on every draw: with versions, what they draw is told by the versions instead.
  && (b.columnsVersion !== undefined ? a.columnsVersion === b.columnsVersion && a.rowVersion === b.rowVersion : a.columns === b.columns);
const DataTableRow = memo(DataTableRowInner, sameRow) as typeof DataTableRowInner;

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  ariaLabel,
  emptyText = "No rows yet.",
  emptyDescription,
  emptyScope = "section",
  footer,
  onRowClick,
  onRowMove,
  selectedRowIndex,
  selectedRowKey,
  defaultSort,
  sortLocale,
  horizontalScroll = false,
  stickyActions = true,
  embedded = false,
  preferenceKey,
  loading = false,
  loadingLabel,
  filterEmptyText = "No rows match the filters.",
  filterAllLabel = "All",
  rowGroup,
  groupToggleLabel = "Show or hide",
  onFiltersChange,
  rememberFilters = true,
  columnsVersion,
  rowVersion,
}: DataTableProps<T>) {
  // The latest columns, read by the filter and sort below, which run again only when `columnsVersion` (if given) changes.
  const latestColumns = useRef(columns);
  latestColumns.current = columns;
  const columnsKey = columnsVersion ?? columns;
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const filterable = columns.some(column => column.filter);
  const [filters, setFilters] = useState<DataTableFilterValues>(() => preferenceKey && filterable && rememberFilters ? readPreference(`${preferenceKey}:filters`, {}) : {});
  const setFilter = (key: string, value: string | string[]) => setFilters(current => {
    const next = { ...current, [key]: value };
    if (preferenceKey && rememberFilters) writePreference(`${preferenceKey}:filters`, next);
    return next;
  });
  useEffect(() => { onFiltersChange?.(filters); }, [filters, onFiltersChange]);
  const filteredRows = useMemo(() => filterable ? filterDataRows(rows, latestColumns.current, filters) : rows, [columnsKey, filterable, filters, rows]);
  const [dragging, setDragging] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [sort, setSort] = useState<{
    key: string;
    direction: "asc" | "desc";
  } | null>(() => preferenceKey
    ? readPreference(`${preferenceKey}:sort`, defaultSort ? { key: defaultSort.key, direction: defaultSort.direction ?? "asc" as const } : null)
    : defaultSort ? { key: defaultSort.key, direction: defaultSort.direction ?? "asc" } : null);
  const displayedRows = useMemo(() => {
    if (!sort || onRowMove) return filteredRows;
    const column = latestColumns.current.find((item) => item.key === sort.key);
    if (!column?.sortValue) return filteredRows;
    const collator = new Intl.Collator(sortLocale, {
      sensitivity: "base",
      numeric: true,
    });
    return filteredRows
      .map((row, index) => ({ row, index }))
      .sort((left, right) => {
        const leftValue = column.sortValue!(left.row);
        const rightValue = column.sortValue!(right.row);
        return compareSortValues(leftValue, rightValue, sort.direction, collator)
          || (left.index - right.index) * (sort.direction === "asc" || leftValue === undefined ? 1 : -1);
      })
      .map((item) => item.row);
  }, [columnsKey, onRowMove, filteredRows, sort, sortLocale]);
  const latest = useRef({ onRowClick, onRowMove, dragging });
  latest.current = { onRowClick, onRowMove, dragging };
  const handlers = useMemo<RowHandlers<T>>(() => ({
    click: (row, index) => latest.current.onRowClick?.(row, index),
    dragStart: (index, event) => { event.dataTransfer.effectAllowed = "move"; setDragging(index); },
    dragOver: (index, event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; setDragOver(index); },
    drop: (index, event) => {
      event.preventDefault();
      const from = latest.current.dragging;
      if (from !== null && from !== index) latest.current.onRowMove?.(from, index);
      setDragging(null);
      setDragOver(null);
    },
    dragEnd: () => { setDragging(null); setDragOver(null); },
  }), []);
  if (loading) return (
    <div className={`ui-data-table ui-data-table-loading ${embedded ? "ui-data-table-embedded" : ""}`.trim()} aria-busy="true">
      <div className="ui-data-table-scroll">
        <table aria-label={ariaLabel}>
          <thead><DataTableHeader columns={columns} /></thead>
          <tbody>
            {Array.from({ length: loading === true ? 6 : loading }, (_, index) => <tr key={index}>
              {columns.map((column, columnIndex) => <td className={columnClassName(column)} style={{ textAlign: column.align }} key={column.key}>
                {column.role === "actions" ? <Skeleton shape="icon" />
                  : <Skeleton width={columnIndex === 0 ? "min(16em, 80%)" : "min(5em, 80%)"} label={index === 0 && columnIndex === 0 ? loadingLabel : undefined} />}
              </td>)}
            </tr>)}
          </tbody>
        </table>
      </div>
      {footer}
    </div>
  );
  if (!rows.length) return (
    <div className={`ui-data-table ${embedded ? "ui-data-table-embedded" : ""}`.trim()}>
      <EmptyState scope={emptyScope} title={emptyText} description={emptyDescription} />
      {footer}
    </div>
  );
  return (
    <div className={`ui-data-table ${horizontalScroll ? "ui-data-table-horizontal" : ""} ${!stickyActions ? "ui-data-table-actions-static" : ""} ${embedded ? "ui-data-table-embedded" : ""}`.trim()}>
      <div className="ui-data-table-scroll">
        <table aria-label={ariaLabel}>
          {/* A grouped header's first row spans columns, so the fixed layout takes each column's width from here. */}
          {columns.some(column => column.groups?.length) && <DataTableColumns columns={columns} />}
          <thead>
            <DataTableHeader columns={columns} renderTitle={column => column.sortValue && !onRowMove ? (
              <button
                type="button"
                className="ui-data-table-sort"
                aria-label={`Sort by ${String(column.title)}`}
                aria-pressed={sort?.key === column.key}
                onClick={() => setSort((current) => {
                  const next = current?.key === column.key
                    ? { key: column.key, direction: current.direction === "asc" ? "desc" : "asc" }
                    : { key: column.key, direction: "asc" as const };
                  if (preferenceKey) writePreference(`${preferenceKey}:sort`, next);
                  return next as { key: string; direction: "asc" | "desc" };
                })}
              >
                <span>{column.title}</span>
                {sort?.key === column.key
                  ? sort.direction === "asc" ? <ArrowUp /> : <ArrowDown />
                  : <ArrowUpDown />}
              </button>
            ) : column.title} />
            {filterable && <DataTableFilterRow columns={columns} rows={rows} values={filters} allLabel={filterAllLabel} onChange={setFilter} />}
          </thead>
          <tbody>
            {!displayedRows.length && <tr><td className="ui-data-table-filter-empty" colSpan={columns.length}>{filterEmptyText}</td></tr>}
            {(rowGroup ? groupDataRows(displayedRows, filteredRows, rowGroup.key) : displayedRows.map(row => ({ type: "row" as const, row, group: undefined as string | undefined }))).map((item, index) => {
              if (item.type === "header") return <DataTableGroupRow key={`group:${item.key}`} columns={columns.length} expanded={!collapsed.has(item.key)} label={groupToggleLabel}
                onToggle={() => setCollapsed(current => { const next = new Set(current); if (next.has(item.key)) next.delete(item.key); else next.add(item.key); return next; })}>
                {rowGroup!.header(item.rows)}</DataTableGroupRow>;
              if (item.group && collapsed.has(item.group)) return null;
              const row = item.row;
              const currentRowKey = rowKey(row, index);
              return <DataTableRow key={currentRowKey} row={row} index={index} currentRowKey={currentRowKey} columns={columns} grouped={Boolean(item.group)} clickable={Boolean(onRowClick)} reorderable={Boolean(onRowMove)} selected={selectedRowKey !== undefined ? selectedRowKey === currentRowKey : selectedRowIndex === index} dragging={dragging === index} dragOver={dragOver === index && dragging !== index} handlers={handlers}
                columnsVersion={columnsVersion} rowVersion={columnsVersion !== undefined ? rowVersion?.(row) : undefined} />;
            })}
          </tbody>
        </table>
      </div>
      {footer}
    </div>
  );
}
