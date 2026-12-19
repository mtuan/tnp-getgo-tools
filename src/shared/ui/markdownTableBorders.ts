import type { Root } from "mdast";
import type { Element, Root as HtmlRoot } from "hast";
import type { Processor } from "unified";

const headerlessSeparator = /^\|(?:[ \t]*:?-+:?[ \t]*\|)+$/;

/** Recognizes separator-first tables and applies the optional border comment. */
export function markdownTableBorders(this: Pick<Processor, "parse">) {
  return (tree: Root, file: { value: unknown }) => {
    const source = String(file.value);
    for (let index = tree.children.length - 1; index >= 0; index--) {
      let table = tree.children[index];
      const previous = tree.children[index - 1];
      if (table.type === "paragraph") {
        const start = table.position?.start.offset;
        const end = table.position?.end.offset;
        if (start === undefined || end === undefined) continue;
        const block = source.slice(start, end);
        const [separator, ...rows] = block.split(/\r?\n/);
        if (!headerlessSeparator.test(separator.trim()) || !rows.length || rows.some(row => !row.trim().startsWith("|"))) continue;
        const columns = separator.trim().split("|").length - 2;
        const parsed = this.parse(`|${"   |".repeat(columns)}\n${block}`) as Root;
        const candidate = parsed.children[0];
        if (parsed.children.length !== 1 || candidate.type !== "table") continue;
        candidate.position = table.position;
        table = candidate;
        tree.children[index] = table;
      }
      if (table.type !== "table" || previous?.type !== "html") continue;
      const border = /^<!--\s*table-border:\s*(none|solid|dashed|dotted|double)\s*-->$/.exec(previous.value.trim())?.[1];
      if (!border) continue;
      table.data = { ...table.data, hProperties: { "data-table-border": border } };
      if (table.position && previous.position) table.position.start = previous.position.start;
      tree.children.splice(index - 1, 1);
    }
  };
}

function isElement(node: Element["children"][number]): node is Element {
  return node.type === "element";
}

function applyTableSpans(section: Element) {
  const rows = section.children.filter(isElement).filter(row => row.tagName === "tr");
  const grid = rows.map(row => row.children.filter(isElement).filter(cell => cell.tagName === "th" || cell.tagName === "td"));
  const covered = new Set<Element>();
  for (const [rowIndex, cells] of grid.entries()) {
    for (const [columnIndex, cell] of cells.entries()) {
      if (covered.has(cell)) continue;
      let rowSpan = 1, colSpan = 1;
      let leading = true;
      let removedLeadingSpan = false;
      cell.children = cell.children.filter(child => {
        const match = child.type === "raw"
          ? /^<!--\s*(rowspan|colspan):\s*(\d+)\s*-->$/.exec(child.value.trim()) : null;
        if (match) {
          const span = Math.max(1, Number(match[2]));
          if (match[1] === "rowspan") rowSpan = span;
          else colSpan = span;
          if (leading) removedLeadingSpan = true;
          return false;
        }
        if (leading && removedLeadingSpan && child.type === "text") {
          // The space after a leading directive separates Markdown metadata from the cell value.
          child.value = child.value.replace(/^[ \t]+/, "");
          if (!child.value) return false;
        }
        leading = false;
        return true;
      });
      if (rowSpan === 1 && colSpan === 1) continue;
      if (rowSpan > grid.length - rowIndex || colSpan > cells.length - columnIndex) continue;
      const rectangle = grid.slice(rowIndex, rowIndex + rowSpan).map(row => row.slice(columnIndex, columnIndex + colSpan));
      const placeholders = rectangle.flat().filter(next => next !== cell);
      if (placeholders.length !== rowSpan * colSpan - 1
        || placeholders.some(next => covered.has(next) || next.children.length)) continue;
      if (colSpan > 1) cell.properties.colSpan = colSpan;
      if (rowSpan > 1) cell.properties.rowSpan = rowSpan;
      placeholders.forEach(next => covered.add(next));
    }
  }
  for (const row of rows) row.children = row.children.filter(child => child.type !== "element" || !covered.has(child));
}

/** An empty Markdown header row defines the columns without rendering a header. */
export function formatMarkdownTables() {
  return (tree: HtmlRoot) => {
    const visit = (parent: HtmlRoot | Element) => {
      for (const node of parent.children) {
        if (node.type !== "element") continue;
        if (node.tagName === "table") {
          const header = node.children.find(child => child.type === "element" && child.tagName === "thead");
          if (header?.type === "element" && header.children.every(row => row.type === "text"
            ? !row.value.trim()
            : row.type === "element" && row.children.every(cell => cell.type === "text"
              ? !cell.value.trim()
              : cell.type === "element" && cell.tagName === "th" && cell.children.length === 0))) {
            node.children = node.children.filter(child => child !== header);
          }
        }
        if (node.tagName === "thead" || node.tagName === "tbody") applyTableSpans(node);
        visit(node);
      }
    };
    visit(tree);
  };
}
