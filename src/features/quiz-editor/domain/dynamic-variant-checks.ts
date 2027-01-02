/**
 * Checks one randomly generated variant of a dynamic question for defects that need no solving: broken values,
 * fractions where the original only has whole numbers, and choice sets that cannot have exactly one correct answer.
 * Whether a variant's story is solvable and its answer unique needs a solver; see the AI variant spot check.
 */

import { choicesOf, planVietnameseChoices, vietnameseChoicesOf } from "./vietnamese-choices.js"

type Variant = {
  text_en?: unknown
  text_vn?: unknown
  explanation?: unknown
  answer?: unknown
}

const brokenValue = /\bNaN\b|\bInfinity\b|\bundefined\b|\bnull\b|\[object Object\]/u
// A decimal or mixed fraction such as 423.5, 423,5 or 423½ (thousands separators like 2.520 are three digits).
const fractionalNumber = /\d+[.,]\d{1,2}(?!\d)|\d+[.,]\d{4,}|[½⅓⅔¼¾⅕⅙⅛]/u

function texts(value: unknown): string[] {
  if (typeof value === "string") return [value]
  if (value && typeof value === "object" && !Array.isArray(value))
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => key === "images" ? [] : texts(child))
  return []
}

function fields(question: Variant): Record<string, string> {
  const answer = question.answer && typeof question.answer === "object" ? question.answer as Record<string, unknown> : {}
  const choices = answer.choices && typeof answer.choices === "object" ? answer.choices as Record<string, unknown> : {}
  return {
    "text.en": texts(question.text_en).join("\n"),
    "text.vi": texts(question.text_vn).join("\n"),
    "explanation": texts(question.explanation).join("\n"),
    "choices": Object.values(choices).map(choice => texts(choice).join(" ") || String(choice)).join("\n"),
    "answer.value": [answer.value, answer.values].flat().filter(value => value !== undefined).map(String).join("\n"),
  }
}

function choiceSet(question: Variant) {
  const answer = question.answer && typeof question.answer === "object" ? question.answer as Record<string, unknown> : {}
  const choices = answer.choices && typeof answer.choices === "object" && !Array.isArray(answer.choices)
    ? answer.choices as Record<string, unknown> : undefined
  return choices ? { choices, correct: answer.correct } : undefined
}

// A person's name such as "Mike" or "Mia (Ngọc)" reads the same in both languages.
const nameLike = /^\p{Lu}\p{L}*(?:\s*\([^()]+\))?$/u

/** Options of a variant that show English in both languages, while the original question has Vietnamese options. */
export function optionsWithoutVietnamese(variant: Variant, origin: Variant): string[] {
  if (!Object.keys(vietnameseChoicesOf(origin.answer)).length) return []
  // "1 inch" is the same in both languages. An original option without Vietnamese text reads the same in both languages, such as a name.
  const same = new Set(Object.entries(choicesOf(origin.answer)).filter(([key]) => !(key in vietnameseChoicesOf(origin.answer))).map(([, text]) => String(text)))
  const names = [...same].some(text => nameLike.test(text))
  const vietnamese = vietnameseChoicesOf(variant.answer)
  const unit = (variant.answer as { unit?: unknown; unit_vn?: unknown }).unit_vn ? "" : String((variant.answer as { unit?: unknown }).unit ?? "")
  const shown = Object.entries(choicesOf(variant.answer)).map(([key, text]) => [key, typeof text === "number" && unit ? `${text} ${unit}` : text] as const)
  return shown.filter(([key, text]) => !(key in vietnamese) && !same.has(String(text)) && !(names && nameLike.test(String(text)))
    && !/^\d+ inch$/.test(String(text)) && planVietnameseChoices({ choices: { [key]: text } }, variant.text_vn, variant.text_en).kind !== "done").map(([, text]) => String(text))
}

/** How `dynamicVariantDefects` starts its message about an option without Vietnamese text. */
export const missingVietnameseDefect = "has no Vietnamese text for the option"

/** Defects of one random variant, compared with the variant generated from the original parameters. */
export function dynamicVariantDefects(variant: Variant, origin: Variant): string[] {
  const defects: string[] = []
  const variantFields = fields(variant)
  const originFields = fields(origin)
  for (const [name, text] of Object.entries(variantFields)) {
    if (!text) continue
    const broken = text.match(brokenValue)
    if (broken && !brokenValue.test(originFields[name] ?? ""))
      defects.push(`${name} shows "${broken[0]}"`)
    const fraction = text.match(fractionalNumber)
    if (fraction && !fractionalNumber.test(originFields[name] ?? ""))
      defects.push(`${name} has the fractional value "${fraction[0]}" where the original only has whole numbers`)
  }
  const variantChoices = choiceSet(variant)
  const originChoices = choiceSet(origin)
  if (variantChoices && originChoices) {
    const keys = Object.keys(variantChoices.choices)
    if (keys.length !== Object.keys(originChoices.choices).length)
      defects.push(`has ${keys.length} choices instead of ${Object.keys(originChoices.choices).length}`)
    const correct = Array.isArray(variantChoices.correct) ? variantChoices.correct : [variantChoices.correct]
    if (!correct.length || correct.some(key => typeof key !== "string" || !keys.includes(key)))
      defects.push(`marks "${String(variantChoices.correct)}" correct, which is not one of its choices`)
    const shown = keys.map(key => JSON.stringify(variantChoices.choices[key]))
    const repeated = shown.filter((value, index) => shown.indexOf(value) !== index)
    if (repeated.length) defects.push(`repeats the choice ${repeated[0]}, so the answer is ambiguous`)
  }
  const untranslated = optionsWithoutVietnamese(variant, origin)
  if (untranslated.length) defects.push(`${missingVietnameseDefect} ${JSON.stringify(untranslated[0])}; give it with vi or otherChoiceVi, also in random variants`)
  return defects
}

// "A", "in B" or "Both (A) and (B)": the letters are part of the question, so the choices cannot move.
const namesLetter = /(?:^|[\s(])[A-H](?=$|[\s).,])/u

const comparisonSign = /^\$?\s*(?:[<>=≤≥≠]|\\(?:lt|gt|leq?|geq?|neq?)\b)\s*\$?$/u
const choicePicture = /asset:|!\[/u

/**
 * True when the choices can at least change places. Choices that name letters, comparison signs and pictures keep
 * their order, and so does the catch-all option, which always stays last.
 */
export function canShuffleChoices(answer: unknown): boolean {
  const { type, choices, otherChoiceKey } = (answer && typeof answer === "object" ? answer : {}) as
    { type?: unknown; choices?: Record<string, unknown>; otherChoiceKey?: unknown }
  if (type !== "text_choice" || !choices || typeof choices !== "object" || Array.isArray(choices)) return false
  const shown = Object.entries(choices).filter(([key]) => key !== otherChoiceKey)
    .map(([, choice]) => texts(choice).join(" ") || String(choice ?? ""))
  return shown.length > 1 && shown.every(choice => choice.trim() && !namesLetter.test(choice)
    && !comparisonSign.test(choice.trim()) && !choicePicture.test(choice))
}

/**
 * Reports a varied choice question whose correct answer has the same letter in every random draw, so that a student
 * learns the letter instead of solving the question. Fixed templates and choices that name letters are left alone,
 * and so is a correct "None of the above": it always stays last, and only the wrong choices move.
 */
export function stuckAnswerDefect(draws: Variant[]): string | undefined {
  if (draws.length < 20) return undefined
  const sets = draws.map(choiceSet)
  const letter = sets[0]?.correct
  if (typeof letter !== "string" || sets.some(set => set?.correct !== letter)) return undefined
  if (draws.every(draw => (draw.answer as { otherChoiceKey?: unknown }).otherChoiceKey === letter)) return undefined
  if (new Set(draws.map(draw => JSON.stringify([draw.text_en, draw.text_vn, choiceSet(draw)?.choices]))).size < 2) return undefined
  const shown = Object.values(sets[0]!.choices).map(choice => texts(choice).join(" ") || String(choice))
  if (shown.some(choice => !choice.trim() || namesLetter.test(choice))) return undefined
  return `The correct answer is ${letter} in all ${draws.length} random draws. Its letter must change between draws: shuffle with QB.answer.choice(correctValue, allValues) without { fixed: true }, or, when the values must stay sorted, draw how many wrong values come before the correct one. Take every letter in the explanation from the generated answer. The original parameters keep the Static order and letter.`
}
