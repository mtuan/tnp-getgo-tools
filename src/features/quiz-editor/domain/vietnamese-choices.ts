import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import { hideMoneyDollars } from "../../../shared/domain/money-dollars.js";

/**
 * Answer options in two languages: `answer.choices` holds the English text and `answer.choices_vn` the Vietnamese one, by the
 * same letters. An option that reads the same in both languages (a number, a formula, a name) is only in `choices`.
 */
type Choices = Record<string, unknown>;

const objectOf = (value: unknown): Choices => value && typeof value === "object" && !Array.isArray(value) ? value as Choices : {};
const isPicture = (value: string) => /^\s*(?:asset:|data:image\/)/.test(value);

export const choicesOf = (answer: unknown): Choices => objectOf(objectOf(answer).choices);
export const vietnameseChoicesOf = (answer: unknown): Choices => objectOf(objectOf(answer).choices_vn);

/** The answer without Vietnamese options that are empty, repeat the English text, or belong to no option. */
export function withCleanVietnameseChoices<T>(answer: T): T {
  if (!answer || typeof answer !== "object" || Array.isArray(answer) || !("choices_vn" in answer)) return answer;
  const { choices_vn, ...rest } = answer as Record<string, unknown>;
  const choices = objectOf(rest.choices);
  const kept = Object.entries(objectOf(choices_vn)).filter(([key, text]) => {
    const english = choices[key];
    return typeof text === "string" && text.trim() && english != null && String(english).trim()
      && !(typeof english === "string" && isPicture(english)) && text.trim() !== String(english).trim();
  });
  if (!kept.length) return rest as T;
  return kept.length === Object.keys(objectOf(choices_vn)).length ? answer : { ...rest, choices_vn: Object.fromEntries(kept) } as T;
}

/** Sets or, with undefined, removes the Vietnamese text of one option. */
export function withVietnameseChoice<T extends Record<string, unknown>>(answer: T, key: string, text: string | undefined): T {
  const { [key]: _old, ...others } = vietnameseChoicesOf(answer);
  const next = text === undefined ? others : { ...vietnameseChoicesOf(answer), [key]: text };
  if (Object.keys(next).length) return { ...answer, choices_vn: next };
  const { choices_vn: _all, ...rest } = answer;
  return rest as T;
}

/** The words of an option: its text without pictures, formulas (also the older `#math:{…}#` form) and prices. */
const wordsOnly = (text: string) => hideMoneyDollars(text)
  .replace(/#math:\{.*?\}#/g, " ")
  .replace(/!\[[^\]\r\n]*\]\([^)\s]+\)/g, " ").replace(/\basset:\S+/g, " ")
  .replace(/\$\$[\s\S]*?\$\$/g, " ").replace(/\$[^$\n]*\$/g, " ");
const words = (text: string) => wordsOnly(text).match(/\p{L}+/gu) ?? [];
/** Units and letters that are written the same in Vietnamese. */
const sameInVietnamese = /^(?:\p{L}|[A-Z]+|mm|cm|dm|km|mg|kg|ml|cl|dl|mL|am|pm|km\/h|kmh)$/u;
const vietnameseLetter = /[ăâđêôơưàằầèềìòồờùừỳảẳẩẻểỉỏổởủửỷãẵẫẽễĩõỗỡũữỹáắấéếíóốớúứýạặậẹệịọộợụựỵ]/iu;

export const hasVietnameseLetters = (text: string) => vietnameseLetter.test(wordsOnly(text).normalize("NFC"));

const key = (text: string) => text.toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9']+/g, " ").trim();
const fixedWordings: Record<string, string> = Object.fromEntries([
  ...["none of the above", "none of these", "none of them", "none of the above is correct", "none of these is correct"]
    .map(text => [text, "Không có đáp án nào đúng"]),
  ...["all of the above", "all of these"].map(text => [text, "Tất cả các đáp án trên đều đúng"]),
  ...["impossible to determine", "it is impossible to determine", "cannot be determined", "it cannot be determined"]
    .map(text => [text, "Không thể xác định"]),
  ...["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    .map((day, index) => [day.toLowerCase(), ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ Nhật"][index]]),
]);

/** The one Vietnamese wording of a phrase that many quizzes repeat, such as "None of the above". */
export const fixedVietnameseChoice = (english: string): string | undefined => {
  const phrase = key(english);
  return Object.hasOwn(fixedWordings, phrase) && !/[$!]/.test(english) ? fixedWordings[phrase] : undefined;
};

const separators: Array<(text: string) => [string, string] | undefined> = [
  text => { const parts = text.split(/\s*\r?\n\s*/).filter(Boolean); return parts.length === 2 ? [parts[0], parts[1]] : undefined; },
  text => { const match = /^(.*\S)\s*\(([^()]+)\)$/s.exec(text); return match ? [match[1], match[2].trim()] : undefined; },
  text => { const parts = text.split(/\s+\/\s+/); return parts.length === 2 ? [parts[0], parts[1]] : undefined; },
  text => { const parts = text.split("/"); return parts.length === 2 ? [parts[0].trim(), parts[1].trim()] : undefined; },
  text => { const parts = text.split(/\s+[-–—|]\s+/); return parts.length === 2 ? [parts[0], parts[1]] : undefined; },
];

/** Letters without signs or spaces, to compare wordings. */
const lettersOnly = (text: string) => text.normalize("NFC").replace(/[^\p{L}]+/gu, "").toLowerCase();

/** "Wednesday Thứ Tư": a known phrase next to its known Vietnamese wording, with only a space between them. */
function splitKnownWording(text: string): { en: string; vi: string } | undefined {
  const parts = text.split(/\s+/);
  for (let at = 1; at < parts.length; at++) {
    const halves = [parts.slice(0, at).join(" "), parts.slice(at).join(" ")];
    for (const [en, vi] of [halves, [halves[1], halves[0]]]) {
      const fixed = fixedVietnameseChoice(en);
      if (!fixed || lettersOnly(fixed) !== lettersOnly(vi)) continue;
      // A bracket that opens or closes nothing is a printing slip.
      const clean = (half: string) => half.includes("(") === half.includes(")") ? half : half.replace(/[()]/g, "").trim();
      return { en: clean(en), vi: clean(vi) };
    }
  }
  return undefined;
}

/** Splits an option that holds both languages, such as "Up / Lên trên" or "Apple (Táo)". The words stay as they are written. */
export function splitBilingualChoice(text: string): { en: string; vi: string } | undefined {
  for (const split of separators) {
    const parts = split(text.trim());
    if (!parts || !parts.every(part => words(part).length)) continue;
    const [first, second] = parts.map(hasVietnameseLetters);
    if (first === second) continue;
    const [en, vi] = first ? [parts[1], parts[0]] : parts;
    // "3 quả táo (3 apples)": numbers and formulas must be in both parts, or the cut went through one text.
    if (sameNumbersAndFormulas(en, vi)) return { en, vi };
  }
  return splitKnownWording(text.trim());
}

const formulas = (text: string) => (hideMoneyDollars(text).match(/#math:\{.*?\}#|\$\$[\s\S]*?\$\$|\$[^$\n]*\$/g) ?? []).sort();
const numbers = (text: string) => (wordsOnly(text).match(/\d+/g) ?? []).sort();
const same = (left: string[], right: string[]) => left.length === right.length && left.every((item, index) => item === right[index]);

/** True when both texts have the same numbers, formulas and pictures. */
export const sameNumbersAndFormulas = (left: string, right: string) => same(formulas(left), formulas(right)) && same(numbers(left), numbers(right))
  && same(inlineImageAssetReferences(left).sort(), inlineImageAssetReferences(right).sort());

export type VietnameseChoicesPlan =
  | { kind: "done" }
  /** Found by the script alone. */
  | { kind: "ready"; choices: Record<string, string>; choices_vn: Record<string, string> }
  /**
   * The AI translates `translate` (letters of English options). For `split` (options with Vietnamese text that the script could not
   * cut) it separates the two languages, or writes the English text of an option that is only in Vietnamese.
   */
  | { kind: "ai"; translate: string[]; split: string[]; choices: Record<string, string>; choices_vn: Record<string, string> };

const questionWords = (text: unknown) => new Set(words(Array.isArray(text) ? text.join("\n") : String(text ?? "")));

/** What the options of a question need to read well in both languages. Names show up in the question texts. */
export function planVietnameseChoices(answer: unknown, textVi: unknown, textEn?: unknown): VietnameseChoicesPlan {
  const stored = choicesOf(answer);
  if (Object.values(vietnameseChoicesOf(answer)).some(text => typeof text === "string" && text.trim())) return { kind: "done" };
  const known = questionWords(textVi), knownEnglish = questionWords(textEn);
  const choices: Record<string, string> = {}, choices_vn: Record<string, string> = {};
  const translate: string[] = [], split: string[] = [];
  for (const [label, value] of Object.entries(stored)) {
    if (typeof value !== "string" || isPicture(value)) continue;
    if (hasVietnameseLetters(value)) {
      // A name such as "Hằng" that the English question uses too.
      if (words(value).every(word => knownEnglish.has(word))) continue;
      const parts = splitBilingualChoice(value);
      if (parts) { choices[label] = parts.en; choices_vn[label] = parts.vi; } else split.push(label);
      continue;
    }
    // Numbers, units, single letters, and names that the Vietnamese question uses too.
    const translatable = words(value).filter(word => !sameInVietnamese.test(word));
    const fixed = fixedVietnameseChoice(value);
    if (fixed) choices_vn[label] = fixed;
    else if (translatable.some(word => !(/^\p{Lu}/u.test(word) && known.has(word)))) translate.push(label);
  }
  // Every wordy option is only in Vietnamese: there is no English to keep, and this never writes a new one.
  if (translate.length || split.length) return { kind: "ai", translate, split, choices, choices_vn };
  return Object.keys(choices_vn).length ? { kind: "ready", choices, choices_vn } : { kind: "done" };
}

const compact = (text: string) => text.normalize("NFC").replace(/[\s\/()|–—-]+/g, "").toLowerCase();

/** Why the AI's options cannot be used; empty when they can. */
export function vietnameseChoiceProblems(answer: unknown, plan: Extract<VietnameseChoicesPlan, { kind: "ai" }>,
  output: { translations: Array<{ key: string; vi: string }>; splits: Array<{ key: string; en: string; vi: string }> }, textEn?: unknown): string[] {
  const stored = choicesOf(answer);
  const problems: string[] = [];
  const listed = (name: string, wanted: string[], found: string[]) => {
    for (const label of wanted) if (found.filter(item => item === label).length !== 1) problems.push(`Option ${label} must be in ${name} exactly once.`);
    for (const label of found) if (!wanted.includes(label)) problems.push(`Option ${label} must not be in ${name}.`);
  };
  listed("translations", plan.translate, output.translations.map(item => item.key));
  listed("splits", plan.split, output.splits.map(item => item.key));
  if (problems.length) return problems;
  for (const { key: label, vi } of output.translations) {
    if (!vi.trim()) problems.push(`Option ${label} has no Vietnamese text.`);
    else if (!sameNumbersAndFormulas(String(stored[label]), vi)) problems.push(`Option ${label} must keep the numbers, formulas and pictures of "${stored[label]}".`);
  }
  for (const { key: label, en, vi } of output.splits) {
    const original = compact(String(stored[label]));
    const onlyVietnamese = compact(vi) === original;
    if (!en.trim() || !vi.trim()) problems.push(`Option ${label} needs its English and its Vietnamese part.`);
    else if (words(en).some(word => hasVietnameseLetters(word) && !questionWords(textEn).has(word))) problems.push(`Option ${label} still has Vietnamese words in its English part.`);
    else if (onlyVietnamese) {
      if (words(en).length && original.includes(compact(en))) problems.push(`Option ${label} already holds its English text: cut it out of "${stored[label]}".`);
      else if (!sameNumbersAndFormulas(String(stored[label]), en)) problems.push(`The English text of option ${label} must keep the numbers, formulas and pictures of "${stored[label]}".`);
    } else if (compact(en + vi) !== original && compact(vi + en) !== original) problems.push(`Option ${label} must be cut into two parts without changing a word of "${stored[label]}", or keep it all as the Vietnamese text when it has no English.`);
  }
  return problems;
}

/** The answer with the options of a finished plan. English options, their order and the correct letter stay. */
export function withPlannedChoices<T>(answer: T, plan: { choices: Record<string, string>; choices_vn: Record<string, string> }): T {
  const stored = choicesOf(answer);
  const merged = { ...plan.choices_vn };
  return withCleanVietnameseChoices({
    ...(answer as object), choices: { ...stored, ...plan.choices },
    choices_vn: Object.fromEntries(Object.keys(stored).filter(label => merged[label]).map(label => [label, merged[label].trim()])),
  } as T);
}

/** An English-language contest keeps its options in English only. */
export const keepsEnglishChoices = (topicId: string) => /^iklc(?:-|$)/i.test(topicId);
