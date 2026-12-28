type Answer = Record<string, unknown>;

const optionKeys = (answer: Answer) =>
  answer.choices && typeof answer.choices === "object" ? Object.keys(answer.choices) : [];

/** One correct option is stored as its letter, several as a list in the order of the options. */
function storedCorrect(answer: Answer, keys: ReadonlySet<string>): string | string[] {
  const correct = optionKeys(answer).filter(key => keys.has(key));
  return correct.length > 1 ? correct : correct[0] ?? "";
}

/** Reads "C" or "C, D" as the correct options of this answer; undefined when a letter is not one of its options. */
export function correctChoiceKeys(answer: Answer, written: string): string | string[] | undefined {
  const options = optionKeys(answer);
  if (options.includes(written)) return written;
  const keys = written.split(/\s*[,;&]\s*|\s+/).filter(Boolean);
  return keys.length && keys.every(key => options.includes(key)) ? storedCorrect(answer, new Set(keys)) : undefined;
}

/** Adds an option to the correct ones, or takes it out. */
export function toggleCorrectChoiceKey(answer: Answer, key: string): Answer {
  const keys = new Set((Array.isArray(answer.correct) ? answer.correct : [answer.correct]).map(value => String(value ?? "")));
  if (!keys.delete(key)) keys.add(key);
  return { ...answer, correct: storedCorrect(answer, keys) };
}
