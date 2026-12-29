import ts from "typescript";

const indentOf = (line: string) => /^[ \t]*/.exec(line)![0];
const lines = (text: string) => text.replace(/\r\n?/g, "\n").split("\n");

/**
 * Spaces each Dynamic line is missing at its start, by line number, when that is the only difference with Static.
 * Undefined when anything else differs, including a Dynamic line with more or other leading whitespace than Static.
 */
export function missingIndents(staticText: string, dynamicText: string): Map<number, string> | undefined {
  const expected = lines(staticText);
  const actual = lines(dynamicText);
  if (expected.length !== actual.length) return undefined;
  const missing = new Map<number, string>();
  for (const [index, line] of expected.entries()) {
    const other = actual[index]!;
    if (line === other) continue;
    const wanted = indentOf(line);
    const present = indentOf(other);
    if (line.slice(wanted.length) !== other.slice(present.length) || !wanted.endsWith(present)) return undefined;
    missing.set(index, wanted.slice(0, wanted.length - present.length));
  }
  return missing;
}

/** Offsets where each authored line of a template literal starts; line breaks inside `${...}` do not count. */
function templateLineStarts(source: string, template: ts.TemplateLiteral, file: ts.SourceFile): number[] {
  const parts = ts.isNoSubstitutionTemplateLiteral(template)
    ? [template] : [template.head, ...template.templateSpans.map(span => span.literal)];
  const starts = [template.getStart(file) + 1];
  for (const part of parts)
    for (let index = part.getStart(file); index < part.getEnd(); index += 1)
      if (source[index] === "\n") starts.push(index + 1);
  return starts;
}

/**
 * Adds missing leading spaces to the template literal of one property (`en`, `text_vn`, …) in generator source.
 * Undefined when the property is not written as exactly one template literal whose lines map onto the rendered text.
 */
export function restoreTemplateIndents(source: string, property: string, missing: Map<number, string>, lineCount: number): string | undefined {
  const file = ts.createSourceFile("generator.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const templates: ts.TemplateLiteral[] = [];
  let assignments = 0;
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) && node.name.text === property) {
      assignments += 1;
      const value = ts.isTaggedTemplateExpression(node.initializer) ? node.initializer.template : node.initializer;
      if (ts.isTemplateExpression(value) || ts.isNoSubstitutionTemplateLiteral(value)) templates.push(value);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (assignments !== 1 || templates.length !== 1) return undefined;
  const starts = templateLineStarts(source, templates[0]!, file);
  if (starts.length !== lineCount) return undefined;
  let result = source;
  for (const [index, spaces] of [...missing].sort(([a], [b]) => b - a))
    result = result.slice(0, starts[index]) + spaces + result.slice(starts[index]!);
  return result;
}
