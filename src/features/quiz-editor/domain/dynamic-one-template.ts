import ts from "typescript";
import { parameterVietnameseDefect } from "./vietnamese-choices-dynamic.js";

interface DynamicCode { paramsGeneratorTs?: string; questionGeneratorTs?: string; explanationGeneratorTs?: string; originParamsTs?: string }

const parse = (code: string) => ts.createSourceFile("code.ts", `(${code.replace(/;\s*$/, "")})`, ts.ScriptTarget.Latest, true);
const oneLine = (text: string) => text.replace(/\s+/g, " ").slice(0, 100);

/** Comparisons such as `count === 40` in a condition. */
function comparisons(node: ts.Node): ts.BinaryExpression[] {
  if (ts.isParenthesizedExpression(node)) return comparisons(node.expression);
  if (!ts.isBinaryExpression(node)) return [];
  if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
    return [...comparisons(node.left), ...comparisons(node.right)];
  return node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken && ts.isLiteralExpression(node.right) ? [node] : [];
}

/** Code that recognises the original version and gives it something of its own. Numbers compared for grammar (`count === 1`) are fine. */
function originalOnlyBranch(code: string, originParamsTs: string): string | undefined {
  const file = parse(code);
  let found: string | undefined;
  const isOriginal = (item: ts.BinaryExpression) => ts.isIdentifier(item.left)
    && new RegExp(`\\b${item.left.text}:\\s*${item.right.getText(file).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[,}\\n]`).test(originParamsTs);
  const visit = (node: ts.Node) => {
    if (found) return;
    const test = ts.isConditionalExpression(node) ? node.condition : ts.isIfStatement(node) ? node.expression : undefined;
    if (test) {
      const compared = comparisons(test);
      const isName = compared.some(item => ts.isPropertyAccessExpression(item.left) && ["name", "en", "vi"].includes(item.left.name.text)
        && /^["']\p{Lu}\p{Ll}/u.test(item.right.getText(file)));
      const several = new Set(compared.filter(isOriginal).filter(item => ts.isNumericLiteral(item.right)).map(item => item.left.getText(file))).size > 2;
      const ownAnswer = ts.isConditionalExpression(node) && compared.length > 0
        && node.whenTrue.getText(file).startsWith("QB.answer.fixedChoice(") && node.whenFalse.getText(file).startsWith("QB.answer.choice(");
      if (isName || several || ownAnswer) found = oneLine(test.getText(file));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/**
 * The original version is an ordinary case of the same question: it and every new version come from one template, and only the
 * parameters differ (tuanma's rule, 2026-12-31).
 */
export function oneTemplateDefects(dynamic: DynamicCode): string[] {
  const defects = [parameterVietnameseDefect(dynamic)].filter(item => item !== undefined);
  for (const field of ["questionGeneratorTs", "explanationGeneratorTs"] as const) {
    const branch = dynamic[field] && originalOnlyBranch(dynamic[field], dynamic.originParamsTs ?? "");
    if (branch) defects.push(`${field} treats the original version as a special case (${branch}). Use one template for the original and new versions; only the parameters may differ. Build the answer in paramsGeneratorTs and originParamsTs.`);
  }
  return defects;
}
