/** Answers that are the same value written in another order. Where the order could matter, they are not the same. */
type SameValue = (left: string, right: string) => boolean

const plain = (text: string) => text.normalize("NFC").replace(/\\(?:left|right)(?![a-z])/g, "").replace(/\\?\$/g, " ").replace(/\s+/g, " ").trim().replace(/\.$/, "")
/** Splits at "and", semicolons and commas, but not at the comma inside "3,5" or "1,000". */
const items = (text: string) => plain(text).split(/\s*(?:;|,(?!\d)|(?<!\p{L})(?:and|và)(?!\p{L}))\s*/iu).filter(Boolean)

const number = "\\d+(?:[.,]\\d+)*(?:/\\d+)?"
const sum = new RegExp(`^${number}(?:\\s*\\+\\s*${number})+(?:\\s*=\\s*${number})?$`, "u")

/** Pairs every left value with its own right one. */
function sameSet<T>(left: readonly T[], right: readonly T[], same: (a: T, b: T) => boolean) {
  const rest = [...right]
  return left.length === right.length && left.every(value => {
    const index = rest.findIndex(other => same(value, other))
    if (index >= 0) rest.splice(index, 1)
    return index >= 0
  })
}

/** "10 + 58 + 32, 20 + 36 + 44" and "32 + 58 + 10, 44 + 36 + 20": the same sums, with their numbers in any order. */
export function sameSums(left: string, right: string, same: SameValue) {
  const [a, b] = [items(left), items(right)]
  if (!a.length || a.length !== b.length || ![...a, ...b].every(item => sum.test(item))) return false
  return a.every((item, index) => {
    const [[terms, total], [others, otherTotal]] = [item, b[index]].map(text => text.split("="))
    return (total === undefined || otherTotal === undefined || same(total.trim(), otherTotal.trim()))
      && sameSet(terms.split("+").map(term => term.trim()), others.split("+").map(term => term.trim()), same)
  })
}

/** "x = 3, y = 10 and x = 6, y = 5" as one group of values per solution, when every solution gives the same variables. */
function solutions(text: string) {
  const groups: Array<Map<string, string>> = []
  for (const item of items(text)) {
    const [, name, value] = /^\(?\s*([a-z])\s*=\s*([^=()]+?)\s*\)?$/iu.exec(item) ?? []
    if (!name) return undefined
    if (!groups.length || groups.at(-1)!.has(name)) groups.push(new Map())
    groups.at(-1)!.set(name, value)
  }
  const names = (group: Map<string, string>) => [...group.keys()].sort().join()
  return groups.length && groups.every(group => names(group) === names(groups[0])) ? groups : undefined
}

/** The same solutions in any order: each value carries its variable, so the order says nothing. */
export function sameSolutions(left: string, right: string, same: SameValue) {
  const [a, b] = [solutions(left), solutions(right)]
  return Boolean(a && b && sameSet(a, b, (one, other) => one.size === other.size
    && [...one].every(([name, value]) => other.has(name) && same(value, other.get(name)!))))
}
