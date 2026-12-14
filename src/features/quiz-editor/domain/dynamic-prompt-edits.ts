import ts from 'typescript';

export type Edit = { start: number; end: number; text: string };

export function applyEdits(source: string, edits: Edit[]) {
  for (const edit of [...edits].sort((a, b) => b.start - a.start))
    source = source.slice(0, edit.start) + edit.text + source.slice(edit.end);
  return source;
}

export function questionObject(source: string) {
  const file = ts.createSourceFile('question.ts', `(${source}\n)`, ts.ScriptTarget.Latest, true);
  const statement = file.statements[0];
  if (!statement || !ts.isExpressionStatement(statement)) return undefined;
  const unwrap = (node: ts.Expression): ts.Expression => {
    while (ts.isParenthesizedExpression(node)) node = node.expression;
    return node;
  };
  const generator = unwrap(statement.expression);
  if (!ts.isArrowFunction(generator) && !ts.isFunctionExpression(generator)) return undefined;
  let body: ts.Expression | undefined;
  const block = ts.isBlock(generator.body) ? generator.body : undefined;
  if (block) {
    const returns: ts.ReturnStatement[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isReturnStatement(node)) returns.push(node);
      else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
    };
    visit(block);
    if (returns.length === 1 && returns[0]!.parent === block) body = returns[0]!.expression;
  } else body = generator.body as ts.Expression;
  const result = body && unwrap(body);
  if (!result || !ts.isObjectLiteralExpression(result)) return undefined;

  const property = (key: string) => result.properties.find(item =>
    item.name && (ts.isIdentifier(item.name) || ts.isStringLiteral(item.name)) && item.name.text === key);
  const initializer = (key: string) => {
    const prop = property(key);
    if (!prop) return undefined;
    const value = ts.isPropertyAssignment(prop) ? unwrap(prop.initializer)
      : ts.isShorthandPropertyAssignment(prop) ? prop.name : undefined;
    if (!value || !ts.isIdentifier(value) || !block) return value;
    for (const statement of block.statements.filter(ts.isVariableStatement)) {
      if (!(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.name.text === value.text && declaration.initializer)
          return unwrap(declaration.initializer);
      }
    }
    return value;
  };
  return { result, property, initializer, start: (node: ts.Node) => node.getStart(file) - 1, end: (node: ts.Node) => node.end - 1 };
}

export function optionEdits(source: string, object: NonNullable<ReturnType<typeof questionObject>>, stem: string): Edit[] {
  const value = object.initializer('text_vn');
  if (!value) return [];
  if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value))
    return [{ start: object.start(value), end: object.end(value), text: JSON.stringify(stem) }];
  const template = ts.isTaggedTemplateExpression(value) ? value.template : value;
  if (ts.isNoSubstitutionTemplateLiteral(template))
    return [{ start: object.start(template), end: object.end(template), text: '`' + escapeTemplate(stem) + '`' }];
  if (!ts.isTemplateExpression(template)) return [];
  // Only cut at a line break inside a template literal token, never through a substitution.
  const tokens = [template.head, ...template.templateSpans.map(span => span.literal)];
  return tokens.flatMap(token => {
    const start = object.start(token) + 1;
    const raw = source.slice(start, object.end(token));
    return Array.from(raw.matchAll(/[^\S\r\n]*\r?\n/gu), match => ({
      start: start + match.index, end: object.end(template) - 1, text: '',
    }));
  }).reverse().slice(0, 32);
}

function escapeTemplate(value: string) {
  return value.replace(/[\\`]/gu, '\\$&').replace(/\$\{/gu, '\\${');
}

/** Only cut an authored suffix starting at the first option in the returned Vietnamese field. */
export function directVietnameseOptionEdits(source: string, stem: string): Edit[] {
  const object = questionObject(source);
  const property = object?.property('text_vn');
  if (!object || !property || !ts.isPropertyAssignment(property)) return [];
  const value = object.initializer('text_vn');
  if (value !== property.initializer) return [];
  return optionEdits(source, object, stem).filter(edit =>
    ts.isStringLiteralLike(value) || /^\s*(?:[-*] +)?\*{0,2}(?:\(A\)|A[.):])\*{0,2}[ \t]+/u.test(source.slice(edit.start)));
}
