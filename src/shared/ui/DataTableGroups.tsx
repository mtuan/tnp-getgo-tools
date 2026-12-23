import type { ReactNode } from "react"
import { ChevronRight } from "lucide-react"

/**
 * Rows that belong together (the quizzes of one PDF): `key` names a row's group, or none. A group of two or more rows
 * gets a header row, `header(rows)`, and its rows stay together under it, in the order they were given, wherever
 * sorting puts the group's first row.
 */
export interface DataRowGroup<T> {
  key(row: T): string | undefined
  header(rows: T[]): ReactNode
}

export type GroupedDataRow<T> = { type: "header"; key: string; rows: T[] } | { type: "row"; row: T; group?: string }

/** `sorted` in display order; `given` in the caller's order, which a group's rows keep. */
export function groupDataRows<T>(sorted: T[], given: T[], keyOf: (row: T) => string | undefined): GroupedDataRow<T>[] {
  const members = new Map<string, T[]>()
  for (const row of given) {
    const key = keyOf(row)
    if (key) members.set(key, [...members.get(key) ?? [], row])
  }
  const result: GroupedDataRow<T>[] = []
  const placed = new Set<string>()
  for (const row of sorted) {
    const key = keyOf(row)
    const group = key ? members.get(key) : undefined
    if (!key || !group || group.length < 2) { result.push({ type: "row", row }); continue }
    if (placed.has(key)) continue
    placed.add(key)
    result.push({ type: "header", key, rows: group }, ...group.map(member => ({ type: "row" as const, row: member, group: key })))
  }
  return result
}

/** A group's header row across the table, with its toggle. */
export function DataTableGroupRow({ columns, expanded, label, children, onToggle }: {
  columns: number; expanded: boolean; label: string; children: ReactNode; onToggle(): void
}) {
  return <tr className={`ui-data-table-group-row${expanded ? " is-expanded" : ""}`} onClick={onToggle}>
    <td colSpan={columns}>
      <div className="ui-data-table-group-row-content">
        <button type="button" className="ui-data-table-group-toggle" aria-expanded={expanded} aria-label={label} onClick={event => { event.stopPropagation(); onToggle() }}>
          <ChevronRight />
        </button>
        {children}
      </div>
    </td>
  </tr>
}
