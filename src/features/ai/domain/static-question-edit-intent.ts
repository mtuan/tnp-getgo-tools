/** Static question data may change only when the latest user instruction names that target. */
export function requestsStaticQuestionEdit(instruction: string): boolean {
  return /^\s*\/(?:fix-static|verify-answer)(?:\s|$)/i.test(instruction)
    || /\b(?:static|original)\s+(?:question|answer)\b/i.test(instruction)
    || /\b(?:fix|update|change|revise|convert)\s+(?:the\s+)?static\b/i.test(instruction)
    || /\bstatic\s+first\b/i.test(instruction)
    || /(?:câu hỏi|đáp án)\s+tĩnh/i.test(instruction);
}
