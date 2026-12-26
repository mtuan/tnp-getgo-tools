/** What an explanation's last line names: "30 (D)" is the value 30 of choice D, and "picture D" or "hình D" only the choice. */
export function conclusionParts(stated: string): { value: string; letter?: string } {
  const text = stated.trim().replace(/[.\s]+$/, "")
  const labelled = /^(.*\S)\s*\(([A-Z])\)$/u.exec(text)
  if (labelled) return { value: labelled[1], letter: labelled[2] }
  const named = /^(?:(?:the )?(?:picture|figure|image|shape|diagram|choice|option|answer)|hình(?: vẽ| ảnh)?|phương án|lựa chọn|đáp án)\s+\(?([a-z])\)?$/iu.exec(text)
  return named ? { value: text, letter: named[1].toUpperCase() } : { value: text }
}

/** The usual last line for an answer: with its letter for a choice, and only the letter when the choice is a picture or words. */
export function conclusionLine(answer: string, language: "en" | "vi", choices?: Record<string, unknown>) {
  const value = String(choices?.[answer] ?? "").trim()
  const stated = !choices || !value ? answer
    : value.includes("asset:") ? `${language === "en" ? "picture" : "hình"} ${answer}`
      : /^[-−]?\d+(?:[.,]\d+)*$/.test(value) ? `${value} (${answer})` : answer
  return language === "en" ? `The answer is ${stated}.` : `Đáp án là ${stated}.`
}
