/**
 * Checks one randomly generated variant of a dynamic question for defects that need no solving: broken values,
 * fractions where the original only has whole numbers, and choice sets that cannot have exactly one correct answer.
 * Whether a variant's story is solvable and its answer unique needs a solver; see the AI variant spot check.
 */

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
  return defects
}
