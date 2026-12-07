/** Static question data may change only when the latest user instruction names that target. */
export function requestsStaticQuestionEdit(instruction: string): boolean {
  return /^\s*\/fix-static(?:\s|$)/i.test(instruction)
    || /\b(?:static|original)\s+(?:question|answer)\b/i.test(instruction)
    || /(?:câu hỏi|đáp án)\s+tĩnh/i.test(instruction);
}
