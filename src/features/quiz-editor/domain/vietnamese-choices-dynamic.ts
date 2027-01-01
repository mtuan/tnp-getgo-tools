import ts from "typescript";
import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";
import { replaceExactStringLiteral } from "./dynamic-inline-edit.js";
import { resetDynamicCode } from "./dynamic-starter.js";
import { questionHasDynamicParams } from "./question-dynamics.js";
import { choicesOf, fixedVietnameseChoice, vietnameseChoicesOf } from "./vietnamese-choices.js";

const otherChoiceOption = /(\botherChoice:\s*)("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')(?!\s*,\s*otherChoiceVi\b)/g;
const literalText = (literal: string) => literal.slice(1, -1).replace(/\\(["'\\])/g, "$1");

/** `otherChoice: none` or the short form `{ otherChoice }`, with the text in a constant of the same code. */
const otherChoiceName = /([{,]\s*)otherChoice(?:\s*:\s*([A-Za-z_$][\w$]*))?(?=\s*[,}])(?!\s*,\s*otherChoiceVi\b)/g;
/** True when the place in the code is directly inside the options object of an answer helper, such as `fixedChoice(a, b, { … })`. */
const insideHelperOptions = (before: string) => {
  let depth = 0;
  for (let at = before.length - 1; at >= 0; at--) {
    if (")]}".includes(before[at])) depth += 1;
    else if ("([{".includes(before[at]) && depth-- === 0) return before[at] === "{" && /[,(]\s*$/.test(before.slice(0, at)) && !/=>\s*\($/.test(before.slice(0, at));
  }
  return false;
};
const constantText = (source: string, name: string) => {
  const found = [...source.matchAll(new RegExp(`\\bconst\\s+${name.replace(/\$/g, "\\$")}\\s*=\\s*("(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*')`, "g"))];
  return found.length === 1 ? literalText(found[0][1]) : undefined;
};

/** Adds the Vietnamese text next to each `otherChoice: 'None of the above'` of the answer helpers. */
export const withOtherChoiceVi = (source: string, vietnamese: Record<string, string>) =>
  source.replace(otherChoiceOption, (match, name: string, literal: string) => {
    const text = literalText(literal);
    return Object.hasOwn(vietnamese, text) ? `${name}${literal}, otherChoiceVi: ${JSON.stringify(vietnamese[text])}` : match;
  }).replace(otherChoiceName, (match, lead: string, name: string | undefined, offset: number, code: string) => {
    // The short form also passes the text around, as in `({ otherChoice }) =>`; only an options argument gets the Vietnamese text.
    if (!insideHelperOptions(code.slice(0, offset + (lead.startsWith("{") ? 1 : 0))) || /^[^{}]*\}\s*\)\s*=>/.test(code.slice(offset + 1))) return match;
    const text = constantText(code, name ?? "otherChoice");
    return text !== undefined && Object.hasOwn(vietnamese, text) ? `${match}, otherChoiceVi: ${JSON.stringify(vietnamese[text])}` : match;
  });

/**
 * The dynamic code for a question whose options got their Vietnamese text, as far as a script can write it: ways to try, simplest
 * first. The caller checks that one reproduces Static in both languages, also in new versions; options made from changing numbers or
 * words still need the AI.
 */
export async function dynamicWithVietnameseChoices<T extends { paramsGeneratorTs: string; questionGeneratorTs: string; originParamsTs: string }>(
  dynamic: T, before: ContestQuizQuestionRecord, after: ContestQuizQuestionRecord,
): Promise<T[]> {
  if (!questionHasDynamicParams(dynamic as never)) {
    // The explanation is not part of the translation, so its code stays as it is.
    const { paramsGeneratorTs, questionGeneratorTs, originParamsTs } = await resetDynamicCode(after);
    return [{ ...dynamic, paramsGeneratorTs, questionGeneratorTs, originParamsTs }];
  }
  const [old, choices, vietnamese] = [choicesOf(before.answer), choicesOf(after.answer), vietnameseChoicesOf(after.answer)];
  const byEnglish = Object.fromEntries(Object.entries(vietnamese).map(([label, text]) => [String(choices[label]), String(text)]));
  const english = (source: string) => Object.entries(choices).reduce((code, [label, text]) =>
    typeof text === "string" && typeof old[label] === "string" && old[label] !== text ? replaceExactStringLiteral(code, old[label], text).source : code, source);
  // The original and new versions share the question generator, so the Vietnamese texts are written there and nowhere else.
  const edited = {
    ...dynamic, paramsGeneratorTs: withoutOptionVietnamese(english(dynamic.paramsGeneratorTs)), originParamsTs: withoutOptionVietnamese(english(dynamic.originParamsTs)),
    questionGeneratorTs: withOtherChoiceVi(english(dynamic.questionGeneratorTs), byEnglish),
  };
  // Options made in the parameters: the generator translates the answer it returns.
  const otherKey = (after.answer as { otherChoiceKey?: string } | undefined)?.otherChoiceKey;
  const texts = Object.fromEntries(Object.entries(byEnglish).filter(([english]) => english !== String(choices[otherKey ?? ""])));
  // Texts in the code that a new version can show and that have a set translation, such as weekdays.
  for (const [, , literal] of dynamic.paramsGeneratorTs.matchAll(/(["'])((?:(?!\1)[^\\\n])+)\1/g)) {
    const text = fixedVietnameseChoice(literal);
    if (text && literal !== String(choices[otherKey ?? ""])) texts[literal] ??= text;
  }
  const presented = withPresentedVietnamese(edited.questionGeneratorTs, {
    ...(Object.keys(texts).length ? { vi: JSON.stringify(texts) } : {}),
    ...(otherKey && vietnamese[otherKey] ? { otherChoiceVi: String(vietnamese[otherKey]) } : {}),
  });
  return presented ? [edited, { ...edited, questionGeneratorTs: presented }] : [edited];
}

/**
 * Gives the answer that the question generator returns its Vietnamese options, whatever way its options are made:
 * `answer` becomes `QB.answer.extend(answer, { vi: … })`. `vi` is code: a map by English option, or a function of the option's value.
 * Returns undefined when the code has no single place that returns the answer, or it already translates its options.
 */
export function withPresentedVietnamese(questionGeneratorTs: string, translation: { vi?: string; otherChoiceVi?: string }): string | undefined {
  const options = [...(translation.vi ? [`vi: ${translation.vi}`] : []), ...(translation.otherChoiceVi ? [`otherChoiceVi: ${JSON.stringify(translation.otherChoiceVi)}`] : [])];
  if (!options.length) return undefined;
  const file = ts.createSourceFile("generator.ts", `(${questionGeneratorTs.replace(/;\s*$/, "")})`, ts.ScriptTarget.Latest, true);
  const answers: Array<ts.PropertyAssignment | ts.ShorthandPropertyAssignment> = [];
  const visit = (node: ts.Node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const named = (name: string) => node.properties.find(item => item.name?.getText(file) === name);
      const answer = named("answer");
      if (named("text_en") && answer && (ts.isPropertyAssignment(answer) || ts.isShorthandPropertyAssignment(answer))) answers.push(answer);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (answers.length !== 1) return undefined;
  const [answer] = answers;
  const put = (start: number, end: number, text: string) => (file.text.slice(0, start) + text + file.text.slice(end)).slice(1, -1);
  if (ts.isShorthandPropertyAssignment(answer)) return put(answer.getStart(file), answer.end, `answer: QB.answer.extend(answer, { ${options.join(", ")} })`);
  const value = answer.initializer;
  const last = ts.isCallExpression(value) && value.expression.getText(file) === "QB.answer.extend" ? value.arguments[1] : undefined;
  if (last && ts.isObjectLiteralExpression(last)) {
    const present = new Set(last.properties.map(item => item.name?.getText(file)));
    const missing = options.filter(option => !present.has(option.slice(0, option.indexOf(":"))));
    if (!missing.length) return undefined;
    const at = last.properties.length ? last.properties[last.properties.length - 1].end : last.getStart(file) + 1;
    return put(at, at, `${last.properties.length ? ", " : " "}${missing.join(", ")}${last.properties.length ? "" : " "}`);
  }
  return put(value.getStart(file), value.end, `QB.answer.extend(${value.getText(file)}, { ${options.join(", ")} })`);
}

const vietnameseOptionNames = new Set(["vi", "otherChoiceVi", "choices_vn"]);

/** The Vietnamese option texts written inside the answer of a piece of parameter code: options of `QB.answer.*` or an answer object. */
function optionVietnameseIn(code: string) {
  const file = ts.createSourceFile("params.ts", `(${code.replace(/;\s*$/, "")})`, ts.ScriptTarget.Latest, true);
  const found: Array<{ property: ts.ObjectLiteralElementLike; object: ts.ObjectLiteralExpression }> = [];
  const visit = (node: ts.Node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const helper = ts.isCallExpression(node.parent) && node.parent.expression.getText(file).startsWith("QB.answer.");
      const answer = node.properties.some(item => item.name?.getText(file) === "choices");
      for (const property of node.properties) if ((helper || answer) && vietnameseOptionNames.has(property.name?.getText(file) ?? "")) found.push({ property, object: node });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { file, found };
}

/**
 * The original version and new versions share one question template, so Vietnamese option texts belong in the question generator only.
 * Returns a message when the parameter code holds its own copy.
 */
export function parameterVietnameseDefect(dynamic: { paramsGeneratorTs?: string; originParamsTs?: string }): string | undefined {
  const places = ([["paramsGeneratorTs", dynamic.paramsGeneratorTs], ["originParamsTs", dynamic.originParamsTs]] as const)
    .filter(([, code]) => code && optionVietnameseIn(code).found.length).map(([name]) => name);
  return places.length ? `${places.join(" and ")} holds Vietnamese option texts. Write them once in questionGeneratorTs with QB.answer.extend(answer, { vi, otherChoiceVi }), which the original and new versions share.` : undefined;
}

/** The parameter code without its Vietnamese option texts. */
export function withoutOptionVietnamese(code: string): string {
  const { file, found } = optionVietnameseIn(code);
  let text = file.text;
  for (const object of [...new Set(found.map(item => item.object))].reverse()) {
    const removed = new Set(found.filter(item => item.object === object).map(item => item.property));
    const kept = object.properties.filter(property => !removed.has(property));
    const call = object.parent;
    if (!kept.length && ts.isCallExpression(call) && call.arguments.length > 1 && call.arguments.at(-1) === object) {
      const before = call.arguments[call.arguments.length - 2];
      // `QB.answer.extend(answer, {})` is just the answer.
      text = call.expression.getText(file) === "QB.answer.extend"
        ? text.slice(0, call.getStart(file)) + text.slice(before.getStart(file), before.end) + text.slice(call.end)
        : text.slice(0, before.end) + text.slice(call.end - 1);
      continue;
    }
    for (const property of [...removed].reverse()) {
      const index = object.properties.indexOf(property);
      // Together with the comma before it, or the one after it for the first option.
      const start = index ? object.properties[index - 1].end : property.getStart(file);
      const end = index ? property.end : object.properties[1]?.getStart(file) ?? property.end;
      text = text.slice(0, start) + text.slice(end);
    }
  }
  return text.slice(1, -1);
}
