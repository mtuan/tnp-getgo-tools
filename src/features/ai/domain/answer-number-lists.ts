/** Fractions on one line, with mixed numbers as one fraction: "1 1/2" is "3/2". */
export const improperFractions = (text: string) => text
  .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, " $1/$2")
  .replace(/(\d+)\s+(\d+)\s*\/\s*(\d+)/g, (_, whole: string, top: string, bottom: string) =>
    `${Number(whole) * Number(bottom) + Number(top)}/${bottom}`)

interface NumberList {
  numbers: string[]
  /** Part labels and words, each with the number of values before it. */
  labels: Array<{ at: number; text: string }>
  words: Array<{ at: number; text: string }>
  /** Every word is a unit: right after a value and before a separator, not "3 to 10", "5n" or "3 million". */
  onlyUnits: boolean
}

const token = /\s*(?:(?<label>\([a-z]\)|[a-z]\s*[):=])|(?<number>-?\d+(?:\.\d+)?(?:\/\d+)?)|(?<word>%|\p{L}+)|(?<mark>[,;()]))/uy
const unit = /^(?:%|[mglhsđ]|(?!(?:hundred|thousand|million|billion|dozen|trăm|nghìn|ngàn|triệu|tỉ|tỷ)(?: |$))\p{L}{2,}(?: \p{L}+)*)$/u

function plainText(answer: string) {
  return improperFractions(answer).normalize("NFC").toLowerCase().replace(/−/g, "-").replace(/\{,\}/g, ",")
    .replace(/\\(?:text|mathrm)\s*\{([^{}]*)\}/g, " $1 ").replace(/\\(?:left|right)(?![a-z])/g, "").replace(/\\%/g, "%")
    .replace(/\\(?:[,;: ]|q?quad(?![a-z]))/g, " ").replace(/\\?\$/g, " ")
    // "(3,10)" is a pair; elsewhere a comma without a space is a thousands separator or unclear.
    .replace(/\([^()]*\)/g, group => /\d,\d{3}(?!\d)/.test(group) ? group : group.replace(/(\d),(?=\d)/g, "$1, "))
    .replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?!,?\d)/g, value => value.replace(/,/g, ""))
    .replace(/[.\s]+$/, "")
}

/** Reads an answer made only of values, part labels, words and separators; anything else (an operator, a clock) is undefined. */
function numberList(answer: string): NumberList | undefined {
  const text = plainText(answer)
  if (/\d,\d/.test(text)) return undefined
  const list: NumberList = { numbers: [], labels: [], words: [], onlyUnits: true }
  let previous: "start" | "label" | "number" | "word" | "separator" | "close" = "start"
  let depth = 0
  token.lastIndex = 0
  while (token.lastIndex < text.length) {
    const groups = token.exec(text)?.groups
    if (!groups) return undefined
    const at = list.numbers.length
    // In "(5 m)" the bracket closes a group; it does not make "m" a part label.
    const closesGroup = depth > 0 && /^[a-z]\s*\)$/.test(groups.label ?? "")
    const word = closesGroup ? groups.label[0] : groups.word
    if (word === "and" || word === "và") previous = "separator"
    else if (word) {
      if (previous === "word") list.words[list.words.length - 1].text += ` ${word}`
      else {
        if (previous !== "number") list.onlyUnits = false
        list.words.push({ at, text: word })
      }
      previous = "word"
    } else if (groups.label) {
      list.labels.push({ at, text: groups.label.replace(/[^a-z]/g, "") })
      previous = "label"
    } else if (groups.number) {
      if (previous === "number" || previous === "close" || (previous === "word" && groups.number.startsWith("-"))) return undefined
      if (previous === "word") list.onlyUnits = false
      list.numbers.push(groups.number)
      previous = "number"
    } else if (groups.mark === "(") {
      if (previous === "number" || previous === "close") return undefined
      depth += 1
      previous = "separator"
    } else if (groups.mark === ")") {
      depth -= 1
      previous = "close"
    } else previous = "separator"
    if (closesGroup) {
      depth -= 1
      previous = "close"
    }
    if (depth < 0) return undefined
  }
  if (!list.words.every(({ text: value }) => unit.test(value))) list.onlyUnits = false
  return depth ? undefined : list
}

function sameNumber(left: string, right: string) {
  if (left === right) return true
  // "1.500" may be 1500 or 1.5, and longer numbers lose digits as a Number.
  if ([left, right].some(value => value.length > 15 || /^-?\d{1,3}\.\d{3}$/.test(value))) return false
  const [a, b] = [left, right].map(value => { const [top, bottom = "1"] = value.split("/"); return Number(top) / Number(bottom) })
  return Math.abs(a - b) < 1e-9
}

const sameMarks = (left: NumberList["labels"], right: NumberList["labels"]) => left.length === right.length
  && left.every((item, index) => item.at === right[index].at && item.text === right[index].text)

/** Labels in their usual order (a, b or x, y, x, y): without it, "y = 3, x = 10" would pass for the pair (3, 10). */
function usualOrder(labels: NumberList["labels"]) {
  const names = [...new Set(labels.map(label => label.text))]
  return names.every((name, index) => !index || names[index - 1] < name)
    && labels.every((label, index) => label.text === names[index % names.length])
}

/**
 * Whether two answers of several values differ only in format: "(3, 10) and (6, 5)" and "x = 3, y = 10; x = 6, y = 5",
 * or "3 times, 800 m" and "a) 3; b) 800". Doubtful cases don't match, because a false match hides a real difference.
 */
export function sameNumberList(left: string, right: string) {
  const [a, b] = [numberList(left), numberList(right)]
  if (!a || !b || a.numbers.length < 2 || a.numbers.length !== b.numbers.length) return false
  if (!a.numbers.every((value, index) => sameNumber(value, b.numbers[index]))) return false
  const labelsMatch = a.labels.length && b.labels.length ? sameMarks(a.labels, b.labels) : usualOrder(a.labels) && usualOrder(b.labels)
  const wordsMatch = a.words.length && b.words.length ? sameMarks(a.words, b.words) : a.onlyUnits && b.onlyUnits
  return labelsMatch && wordsMatch
}
