import type { Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { markdownTableBorders } from "./markdownTableBorders";

export type TableCell = { text: string; rowSpan: number; colSpan: number };
export type TablePosition = { row: number; column: number };
export type MarkdownTable = { border: string; header: boolean; separators: string[]; rows: TableCell[][] };
const blankCell = (): TableCell => ({ text: "", rowSpan: 1, colSpan: 1 });
const borderPattern = /^<!--\s*table-border:\s*(none|solid|dashed|dotted|double)\s*-->$/;
const parser = unified().use(remarkParse).use(remarkGfm).use(markdownTableBorders);

export function markdownTableRanges(text: string): { start: number; end: number }[] {
  const tree = parser.runSync(parser.parse(text), text) as Root;
  return tree.children.flatMap(node => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    return node.type === "table" && start !== undefined && end !== undefined ? [{ start, end }] : [];
  });
}

function rowValues(line: string): string[] {
  const body = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return body.split(/(?<!\\)\|/).map(value => value.trim());
}

export function parseEditableMarkdownTable(markdown: string): MarkdownTable {
  const lines = markdown.split(/\r?\n/).filter(line => line.trim());
  const style = borderPattern.exec(lines[0]?.trim() ?? "")?.[1];
  if (style) lines.shift();
  const separatorIndex = lines.findIndex(line => rowValues(line).every(value => /^:?-+:?$/.test(value)));
  if (separatorIndex < 0) throw new Error("Invalid Markdown table");
  const separators = rowValues(lines.splice(separatorIndex, 1)[0]);
  const rows = lines.map(line => {
    const values = rowValues(line);
    return separators.map((_, column) => {
      const cell = blankCell();
      cell.text = (values[column] ?? "").replace(/<!--\s*(rowspan|colspan):\s*(\d+)\s*-->/g, (_, attribute: string, size: string) => {
        if (attribute === "rowspan") cell.rowSpan = Math.max(1, Number(size));
        else cell.colSpan = Math.max(1, Number(size));
        return "";
      }).trim().replace(/&#10;/g, "\n");
      return cell;
    });
  });
  const header = separatorIndex === 1 && rows[0].some(cell => cell.text);
  if (separatorIndex === 1 && !header) rows.shift();
  return { border: style ?? "", header, separators, rows };
}

export function serializeEditableMarkdownTable(table: MarkdownTable): string {
  const asRow = (values: string[]) => `| ${values.join(" | ")} |`;
  const rows = table.rows.map(row => asRow(row.map(cell => [
    cell.rowSpan > 1 ? `<!-- rowspan: ${cell.rowSpan} -->` : "",
    cell.colSpan > 1 ? `<!-- colspan: ${cell.colSpan} -->` : "",
    cell.text.trim().replace(/(?<!\\)\|/g, "\\|").replace(/\r?\n/g, "&#10;"),
  ].filter(Boolean).join(" "))));
  rows.splice(Number(table.header), 0, asRow(table.separators));
  if (table.border) rows.unshift(`<!-- table-border: ${table.border} -->`, "");
  return rows.join("\n");
}

const cellKey = (row: number, column: number) => `${row}:${column}`;

export function coveredTableCells(table: MarkdownTable): Set<string> {
  const covered = new Set<string>();
  table.rows.forEach((cells, row) => cells.forEach((cell, column) => {
    if (covered.has(cellKey(row, column)) || cell.rowSpan > table.rows.length - row
      || cell.colSpan > table.separators.length - column || (table.header && row === 0 && cell.rowSpan > 1)) return;
    const positions = table.rows.slice(row, row + cell.rowSpan).flatMap((next, offset) =>
      next.slice(column, column + cell.colSpan).map((value, index) => ({ value, key: cellKey(row + offset, column + index) })));
    const placeholders = positions.slice(1);
    if (placeholders.some(item => item.value.text || covered.has(item.key))) return;
    placeholders.forEach(item => covered.add(item.key));
  }));
  return covered;
}

export function mergeTableCells(table: MarkdownTable, selection: TablePosition[]): MarkdownTable | undefined {
  if (selection.length < 2) return;
  const firstRow = Math.min(...selection.map(cell => cell.row));
  const lastRow = Math.max(...selection.map(cell => cell.row));
  const firstColumn = Math.min(...selection.map(cell => cell.column));
  const lastColumn = Math.max(...selection.map(cell => cell.column));
  const rowSpan = lastRow - firstRow + 1, colSpan = lastColumn - firstColumn + 1;
  if (selection.length !== rowSpan * colSpan || (table.header && firstRow === 0 && rowSpan > 1)) return;
  const covered = coveredTableCells(table);
  const cells = selection.map(({ row, column }) => table.rows[row][column]);
  if (cells.some((cell, index) => cell.colSpan !== 1 || cell.rowSpan !== 1
    || covered.has(cellKey(selection[index].row, selection[index].column)))) return;
  const rows = table.rows.map((cells, row) => cells.map((cell, column) =>
    row >= firstRow && row <= lastRow && column >= firstColumn && column <= lastColumn ? blankCell() : cell));
  const text = table.rows.slice(firstRow, lastRow + 1)
    .flatMap(row => row.slice(firstColumn, lastColumn + 1)).map(cell => cell.text).filter(Boolean).join("\n");
  rows[firstRow][firstColumn] = { text, rowSpan, colSpan };
  return { ...table, rows };
}

/** Collapse the selected columns into one column, preserving a separate result in each row. */
export function mergeTableColumns(table: MarkdownTable, columns: number[]): MarkdownTable | undefined {
  if (columns.length < 2) return;
  const start = columns[0], end = columns[columns.length - 1];
  const covered = coveredTableCells(table);
  const rows = table.rows.map((row, rowIndex) => {
    const normalized = row.map((cell, index) => {
      if (covered.has(cellKey(rowIndex, index))) return blankCell();
      const intersects = index <= end && index + cell.colSpan > start;
      return intersects ? { ...cell, rowSpan: 1, colSpan: 1 } : cell;
    });
    const text = normalized.slice(start, end + 1).map(cell => cell.text).filter(Boolean).join("\n");
    return [...normalized.slice(0, start), { ...blankCell(), text }, ...normalized.slice(end + 1)];
  });
  return {
    ...table, rows,
    separators: [...table.separators.slice(0, start + 1), ...table.separators.slice(end + 1)],
  };
}

export function splitTableCell(table: MarkdownTable, { row, column }: TablePosition): MarkdownTable {
  return { ...table, rows: table.rows.map((cells, rowIndex) => rowIndex !== row ? cells
    : cells.map((cell, index) => index === column ? { ...cell, rowSpan: 1, colSpan: 1 } : cell)) };
}

export function appendTableRow(table: MarkdownTable): MarkdownTable {
  return { ...table, rows: [...table.rows, table.separators.map(blankCell)] };
}

export function appendTableColumn(table: MarkdownTable): MarkdownTable {
  return { ...table, separators: [...table.separators, "---"], rows: table.rows.map(row => [...row, blankCell()]) };
}

export function tableColumnLabel(column: number): string {
  const letters: string[] = [];
  for (let index = column + 1; index > 0; index = Math.floor((index - 1) / 26))
    letters.unshift(String.fromCharCode(65 + (index - 1) % 26));
  return letters.join("");
}

export function writeTableCells(table: MarkdownTable, start: TablePosition, values: string[][]): MarkdownTable {
  const height = Math.max(table.rows.length, start.row + values.length);
  const width = Math.max(table.separators.length, ...values.map(row => start.column + row.length));
  const covered = coveredTableCells(table);
  return {
    ...table,
    separators: Array.from({ length: width }, (_, col) => table.separators[col] ?? "---"),
    rows: Array.from({ length: height }, (_, row) => Array.from({ length: width }, (_, col) => {
      const current = table.rows[row]?.[col] ?? blankCell();
      const text = values[row - start.row]?.[col - start.column];
      return text === undefined || covered.has(cellKey(row, col)) ? current : { ...current, text };
    })),
  };
}

export function clearTableCells(table: MarkdownTable, selection: TablePosition[]): MarkdownTable {
  const selected = new Set(selection.map(({ row, column }) => cellKey(row, column)));
  return { ...table, rows: table.rows.map((cells, row) => cells.map((cell, column) =>
    selected.has(cellKey(row, column)) ? { ...cell, text: "" } : cell)) };
}

/** Project every cell, including a surviving part of a merge, into the remaining rows and columns. */
export function deleteTableAxis(table: MarkdownTable, axis: "row" | "column", indices: number[]): MarkdownTable {
  const removed = new Set(indices);
  const rowIndices = table.rows.map((_, index) => index).filter(index => axis !== "row" || !removed.has(index));
  const colIndices = table.separators.map((_, index) => index).filter(index => axis !== "column" || !removed.has(index));
  if (!rowIndices.length || !colIndices.length) return table;
  const covered = coveredTableCells(table);
  const rows = rowIndices.map(() => colIndices.map(blankCell));
  table.rows.forEach((cells, row) => cells.forEach((cell, column) => {
    if (covered.has(cellKey(row, column))) return;
    const survivingRows = rowIndices.filter(index => index >= row && index < row + cell.rowSpan);
    const survivingCols = colIndices.filter(index => index >= column && index < column + cell.colSpan);
    if (!survivingRows.length || !survivingCols.length) return;
    rows[rowIndices.indexOf(survivingRows[0])][colIndices.indexOf(survivingCols[0])] = {
      text: cell.text, rowSpan: survivingRows.length, colSpan: survivingCols.length,
    };
  }));
  return { ...table, header: table.header && rowIndices[0] === 0, rows,
    separators: colIndices.map(index => table.separators[index]) };
}
