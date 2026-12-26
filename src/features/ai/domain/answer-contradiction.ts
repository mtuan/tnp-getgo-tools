import { conclusionParts } from "./answer-conclusion.js"
import { sameAnswer } from "./answer-agreement.js"
import { improperFractions, sameNumberList } from "./answer-number-lists.js"

type Answer = Record<string, unknown>
type Solution = { correctChoice: string; correctValue: string; explanation: { en?: string; vi?: string } }

/** `stated`: the answer an explanation ends on. `picked`: the different one given with it. */
export interface AnswerContradiction { stated: string; picked: string }

const conclusion = /(?:^|[.!?]\s+|\n\s*)(?:[-*•]\s+)?(?:\*\*)?(?:(?:so|thus|therefore|hence),?\s+)?(?:the (?:correct |final )?(?:answer|choice) is|(?:(?:vậy|do đó|vì vậy),?\s+)?(?:đáp án|đáp số)(?: đúng)? là)\s*:?\s*([^\n]+?)\s*$/iu
const plain = (text: string) => improperFractions(text.replace(/\\([dt]?frac)\s*(\d)\s*(\d)(?!\d)/g, "\\$1{$2}{$3}").replace(/\\(?:text|mathrm)\s*\{([^{}]*)\}/g, " $1 ").replace(/\\[,;: ]/g, " ").replace(/\*\*|\$/g, ""))
  .normalize("NFC").replace(/−|–(?=\s*\d)/g, "-").replace(/\s+/g, " ").trim().replace(/^:\s*|[.\s]+$/g, "")

interface Value { numbers: number[]; words: string }

/** A value made of numbers with units or words; undefined for formulas, times, picture references and anything unclear. */
function readValue(text: string): Value | undefined {
  if (/asset:|[=+×÷*^<>√\\:%²³¹⁰⁴-⁹]|\d\s*-\s*\d|\p{L}\)?\s*[/-]|[/-]\s*\(?\p{L}|million|billion|thousand|hundred|nghìn|ngàn|triệu|tỉ|tỷ|trăm/iu.test(text)) return undefined
  // "1.500" may be 1500 or 1.5; "1,500" and "12,5" are read as written in English and Vietnamese.
  if (/(?<!\d)\d{1,3}\.\d{3}(?!\d)/.test(text)) return undefined
  const digits = text.replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/(\d),(?=\d)/g, "$1.")
  const numbers = [...digits.matchAll(/-?\d+(?:\.\d+)?(?:\/\d+)?/g)].map(([number]) => {
    const [top, bottom = "1"] = number.split("/")
    return Number(top) / Number(bottom)
  })
  if (!numbers.length || !numbers.every(Number.isFinite)) return undefined
  return { numbers, words: digits.replace(/-?\d+(?:\.\d+)?(?:\/\d+)?/g, " ").replace(/[^\p{L}]+/gu, " ").trim().toLowerCase() }
}

const sameNumbers = (left: Value, right: Value) => left.numbers.length === right.numbers.length
  && [...left.numbers].sort().every((number, index) => Math.abs(number - [...right.numbers].sort()[index]) < 1e-9)

const ratio = (text: string) => {
  const parts = /^(\d+)\s*:\s*(\d+)$/.exec(text)
  return parts && Number(parts[2]) ? parts.slice(1).map(Number) : undefined
}

/** "3:1" and "16:9". Equal or turned-around ratios are the same; two-digit minutes can be a time, so they are not judged. */
function differentRatios(left: string, right: string) {
  const [a, b] = [ratio(left), ratio(right)]
  if (!a || !b || [left, right].every(text => /:\s*[0-5]\d$/.test(text))) return false
  return a[0] * b[1] !== a[1] * b[0] && a[0] * b[0] !== a[1] * b[1]
}

function sameText(left: string, right: string) {
  if (!left || !right) return false
  if (left.toLowerCase() === right.toLowerCase() || sameAnswer(left, right) || sameNumberList(left, right)) return true
  const [a, b] = [readValue(left), readValue(right)]
  return Boolean(a && b && sameNumbers(a, b))
}

/** Two single numbers that differ, with the same unit or none. */
function differentNumbers(left: string, right: string) {
  if (differentRatios(left, right)) return true
  const [a, b] = [readValue(left), readValue(right)]
  return Boolean(a && b && a.numbers.length === 1 && b.numbers.length === 1 && a.words === b.words && !sameNumbers(a, b))
}

/** Whether a stated answer can only mean another choice than `key`. Any reading that fits `key` is enough to say no. */
function namesAnotherChoice(stated: string, key: string, choices: Record<string, string>) {
  const picked = choices[key]
  if (stated.toUpperCase() === key || sameText(stated, picked)) return false
  const otherValue = (text: string) => {
    if (!text || sameText(text, picked)) return false
    return Object.entries(choices).some(([other, value]) => other !== key && !value.includes("asset:") && sameText(text, value))
  }
  const conclusion = conclusionParts(stated)
  if (conclusion.letter && conclusion.letter in choices) {
    // "3 (E)" picks E, but 3 is another choice's value.
    const { letter, value } = conclusion
    return letter === key ? otherValue(value) : !sameText(value, picked)
  }
  const [, letter, rest = ""] = /^(?:(?:choice|option|answer|phương án|lựa chọn|đáp án)\s+)?\(?([A-Z])\)?(?:\s*[(:=,–-]\s*(.*?)\)?)?$/iu.exec(stated) ?? []
  const named = letter?.toUpperCase()
  if (named && named in choices) {
    // "E (3)" picks E in words, but 3 is another choice's value.
    if (named === key) return otherValue(rest.trim())
    return !sameText(rest.trim(), picked)
  }
  return otherValue(stated) || (!picked.includes("asset:") && differentNumbers(stated, picked))
}

const statedAnswer = (explanation: string | undefined) => {
  const last = (explanation ?? "").trimEnd().split(/\r?\n/).filter(line => line.trim()).at(-1)
  const found = last && conclusion.exec(last)?.[1]
  return found ? plain(found) : undefined
}

/**
 * Finds an explanation whose last line clearly states another answer than the one picked with it. Anything that can be
 * read as the picked answer, or has no clear conclusion, is not a contradiction.
 */
export function answerContradiction(answer: Answer, solution: Solution): AnswerContradiction | undefined {
  const choices = answer.choices && typeof answer.choices === "object"
    ? Object.fromEntries(Object.entries(answer.choices as Answer).map(([key, value]) => [key.toUpperCase(), plain(String(value ?? ""))])) : undefined
  const key = solution.correctChoice.trim().toUpperCase()
  const picked = plain(solution.correctValue)
  for (const text of [solution.explanation.en, solution.explanation.vi]) {
    const stated = statedAnswer(text)
    if (!stated) continue
    if (choices ? key in choices && namesAnotherChoice(stated, key, choices)
      : !Array.isArray(answer.correct) && !sameText(stated, picked) && differentNumbers(stated, picked))
      return { stated, picked: choices ? (choices[key].includes("asset:") ? key : `${key} (${choices[key]})`) : picked }
  }
  return undefined
}
