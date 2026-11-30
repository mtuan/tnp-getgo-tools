type ChoiceAnswer = Record<string, unknown> & {
  choices?: Record<string, unknown>;
  otherChoiceKey?: string;
};

const catchAllChoicePatterns = [
  /\bnone of (?:the above|these)\b/,
  /\ball of (?:the above|these)\b/,
  /\bneither of (?:the above|these)\b/,
  /\bkhong (?:co )?(?:dap an|phuong an|lua chon) nao (?:o )?tren\b/,
  /\btat ca (?:cac )?(?:dap an|phuong an|lua chon) (?:o )?tren\b/,
  /\bkhong (?:dap an|phuong an|lua chon) nao dung\b/,
  /\btat ca (?:deu )?dung\b/,
] as const;

function searchableChoiceText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function detectOtherChoiceKey(answer: ChoiceAnswer): string | undefined {
  const choices = answer.choices;
  if (!choices || typeof choices !== "object" || Array.isArray(choices)) return undefined;
  const currentKey = typeof answer.otherChoiceKey === "string" && answer.otherChoiceKey in choices
    ? answer.otherChoiceKey
    : undefined;
  const candidates = Object.entries(choices)
    .filter(([, value]) => {
      const text = searchableChoiceText(value);
      return text && catchAllChoicePatterns.some((pattern) => pattern.test(text));
    })
    .map(([key]) => key);
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1)
    return currentKey && candidates.includes(currentKey) ? currentKey : undefined;
  return currentKey;
}

export function normalizeOtherChoiceAnswer<T extends ChoiceAnswer>(answer: T): T {
  const detectedKey = detectOtherChoiceKey(answer);
  const currentKey = typeof answer.otherChoiceKey === "string" ? answer.otherChoiceKey : undefined;
  if (detectedKey === currentKey) return answer;
  const normalized = { ...answer };
  if (detectedKey) normalized.otherChoiceKey = detectedKey;
  else delete normalized.otherChoiceKey;
  return normalized;
}

export function normalizeGeneratedOtherChoice<
  T extends { question: { answer: ChoiceAnswer } },
>(generated: T): T {
  const answer = normalizeOtherChoiceAnswer(generated.question.answer);
  return answer === generated.question.answer
    ? generated
    : { ...generated, question: { ...generated.question, answer } };
}

