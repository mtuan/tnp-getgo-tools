import { X } from "lucide-react";
import { Input } from "./Input";
import { MultiSelect } from "./MultiSelect";
import { Select, type SelectOption } from "./Select";

/**
 * A column's filter in the table's filter row: free text (rows whose value contains it), one value from a list, or
 * any of several. Without `options`, the list is the column's values in the rows.
 */
export type DataColumnFilter<T> =
  | { type: "text"; value(row: T): string | undefined; placeholder?: string }
  | { type: "select" | "multi-select"; value(row: T): string | string[] | undefined; options?: SelectOption[]; placeholder?: string };

/** The filter row's values by column key: text, the chosen value, or the chosen values. "" and [] filter nothing. */
export type DataTableFilterValues = Record<string, string | string[]>;

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
const listOf = (value: string | string[] | undefined) => value === undefined ? [] : Array.isArray(value) ? value : [value];

/** The rows every set filter keeps. Text matches anywhere, ignoring case and Vietnamese marks. */
export function filterDataRows<T>(rows: T[], columns: Array<{ key: string; filter?: DataColumnFilter<T> }>, values: DataTableFilterValues): T[] {
  const active = columns.flatMap(column => {
    const value = values[column.key];
    if (!column.filter || value === undefined || (Array.isArray(value) ? !value.length : !value.trim())) return [];
    const filter = column.filter;
    if (filter.type === "text") {
      const wanted = plain(String(value).trim());
      return [(row: T) => plain(filter.value(row) ?? "").includes(wanted)];
    }
    const chosen = new Set(listOf(value));
    return [(row: T) => listOf(filter.value(row)).some(item => chosen.has(item))];
  });
  return active.length ? rows.filter(row => active.every(keep => keep(row))) : rows;
}

/** The choices of a list filter: its own options, or the column's values in the rows, sorted. */
export function filterOptions<T>(filter: DataColumnFilter<T>, rows: T[]): SelectOption[] {
  if (filter.type === "text") return [];
  if (filter.options) return filter.options;
  const values = [...new Set(rows.flatMap(row => listOf(filter.value(row))).filter(Boolean))];
  return values.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(value => ({ value, label: value }));
}

/** The row under the header with each filterable column's control. */
export function DataTableFilterRow<T>({ columns, rows, values, allLabel, onChange }: {
  columns: Array<{ key: string; title: unknown; filter?: DataColumnFilter<T>; className?: string }>;
  rows: T[];
  values: DataTableFilterValues;
  allLabel: string;
  onChange(key: string, value: string | string[]): void;
}) {
  return <tr className="ui-data-table-filters">
    {columns.map(column => {
      const filter = column.filter;
      const label = `${typeof column.title === "string" ? column.title : column.key}`;
      if (!filter) return <th key={column.key} className={column.className} aria-hidden="true" />;
      const value = values[column.key];
      if (filter.type === "text") {
        const text = typeof value === "string" ? value : "";
        return <th key={column.key} className={column.className}>
          <div className="ui-data-table-filter-text">
            <Input value={text} placeholder={filter.placeholder ?? label} aria-label={label} onChange={event => onChange(column.key, event.target.value)}
              onKeyDown={event => { if (event.key === "Escape" && text) { event.stopPropagation(); onChange(column.key, ""); } }} />
            {text && <button type="button" className="ui-data-table-filter-clear" aria-label={`Clear ${label}`} onClick={() => onChange(column.key, "")}><X /></button>}
          </div>
        </th>;
      }
      const options = filterOptions(filter, rows);
      return <th key={column.key} className={column.className}>
        {filter.type === "select"
          ? <Select ariaLabel={label} value={typeof value === "string" ? value : ""} placeholder={filter.placeholder ?? allLabel}
            options={[{ value: "", label: allLabel }, ...options]} onValueChange={next => onChange(column.key, next)} />
          : <MultiSelect ariaLabel={label} presentation="text" value={listOf(value)} placeholder={filter.placeholder ?? allLabel} options={options}
            onValueChange={next => onChange(column.key, next)} />}
      </th>;
    })}
  </tr>;
}
