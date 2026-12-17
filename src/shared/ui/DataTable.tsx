import { memo, useMemo, useState, type DragEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { readPreference, writePreference } from "./preferences";
import { EmptyState } from "./EmptyState";
import { Skeleton } from "./Skeleton";

export interface DataColumn<T> {
  key: string;
  title: ReactNode;
  width?: string | number;
  align?: "left" | "center" | "right";
  className?: string;
  role?: "actions";
  render(row: T, index: number): ReactNode;
  sortValue?(row: T): string | number;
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
}

function columnClassName<T>(column: DataColumn<T>): string | undefined {
  return [column.role === "actions" && "ui-data-table-actions-column", column.className]
    .filter(Boolean)
    .join(" ") || undefined;
}

export function DataTableHeader<T>({ columns }: { columns: DataColumn<T>[] }) {
  return <tr>{columns.map((column) => <th className={columnClassName(column)} style={{ width: column.width, textAlign: column.align }} key={column.key}>{column.title}</th>)}</tr>;
}

export function DataTableColumns<T>({ columns }: { columns: DataColumn<T>[] }) {
  return <colgroup>{columns.map((column) => <col key={column.key} style={{ width: column.width }} />)}</colgroup>;
}

export function DataTableCells<T>({ columns, row, index }: { columns: DataColumn<T>[]; row: T; index: number }) {
  return <>{columns.map((column) => <td className={columnClassName(column)} style={{ textAlign: column.align }} key={column.key}>{column.render(row, index)}</td>)}</>;
}

interface TableRowProps<T> {
  row: T; index: number; currentRowKey: string; columns: DataColumn<T>[];
  clickable: boolean; reorderable: boolean; selected: boolean; dragging: boolean; dragOver: boolean;
  onClick?(): void; onDragStart?(event: DragEvent<HTMLTableRowElement>): void;
  onDragOver?(event: DragEvent<HTMLTableRowElement>): void; onDrop?(event: DragEvent<HTMLTableRowElement>): void; onDragEnd?(): void;
}
function DataTableRowInner<T>({ row, index, currentRowKey, columns, clickable, reorderable, selected, dragging, dragOver, onClick, onDragStart, onDragOver, onDrop, onDragEnd }: TableRowProps<T>) {
  return <tr draggable={reorderable} className={[clickable && "clickable", reorderable && "reorderable", selected && "is-selected", dragging && "dragging", dragOver && "drag-over"].filter(Boolean).join(" ")} onClick={onClick} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop} onDragEnd={onDragEnd} data-row-key={currentRowKey}>
    {columns.map((column) => <td className={columnClassName(column)} style={{ textAlign: column.align }} key={column.key}>{column.render(row, index)}</td>)}
  </tr>;
}
const DataTableRow = memo(DataTableRowInner) as typeof DataTableRowInner;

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
}: DataTableProps<T>) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [sort, setSort] = useState<{
    key: string;
    direction: "asc" | "desc";
  } | null>(() => preferenceKey
    ? readPreference(`${preferenceKey}:sort`, defaultSort ? { key: defaultSort.key, direction: defaultSort.direction ?? "asc" as const } : null)
    : defaultSort ? { key: defaultSort.key, direction: defaultSort.direction ?? "asc" } : null);
  const displayedRows = useMemo(() => {
    if (!sort || onRowMove) return rows;
    const column = columns.find((item) => item.key === sort.key);
    if (!column?.sortValue) return rows;
    const collator = new Intl.Collator(sortLocale, {
      sensitivity: "base",
      numeric: true,
    });
    return rows
      .map((row, index) => ({ row, index }))
      .sort((left, right) => {
        const leftValue = column.sortValue!(left.row);
        const rightValue = column.sortValue!(right.row);
        const comparison =
          typeof leftValue === "number" && typeof rightValue === "number"
            ? leftValue - rightValue
            : collator.compare(String(leftValue), String(rightValue));
        return (comparison || left.index - right.index) * (sort.direction === "asc" ? 1 : -1);
      })
      .map((item) => item.row);
  }, [columns, onRowMove, rows, sort, sortLocale]);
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
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  className={columnClassName(column)}
                  style={{ width: column.width, textAlign: column.align }}
                  key={column.key}
                >
                  {column.sortValue && !onRowMove ? (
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
                  ) : column.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {displayedRows.map((row, index) => {
              const currentRowKey = rowKey(row, index);
              return <DataTableRow key={currentRowKey} row={row} index={index} currentRowKey={currentRowKey} columns={columns} clickable={Boolean(onRowClick)} reorderable={Boolean(onRowMove)} selected={selectedRowKey !== undefined ? selectedRowKey === currentRowKey : selectedRowIndex === index} dragging={dragging === index} dragOver={dragOver === index && dragging !== index} onClick={onRowClick ? () => onRowClick(row, index) : undefined} onDragStart={onRowMove ? (event) => { event.dataTransfer.effectAllowed = "move"; setDragging(index); } : undefined} onDragOver={onRowMove ? (event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; setDragOver(index); } : undefined} onDrop={onRowMove ? (event) => { event.preventDefault(); if (dragging !== null && dragging !== index) onRowMove(dragging, index); setDragging(null); setDragOver(null); } : undefined} onDragEnd={onRowMove ? () => { setDragging(null); setDragOver(null); } : undefined} />;
            })}
          </tbody>
        </table>
      </div>
      {footer}
    </div>
  );
}
