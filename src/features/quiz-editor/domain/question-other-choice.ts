type ChoiceAnswer = Record<string, unknown> & {
  choices?: Record<string, unknown>;
  otherChoiceKey?: string;
};

const catchAllChoicePatterns = [
  /^more than \d+$/,
  /\bnone of (?:the above|these)\b/,
  /\ball of (?:the above|these)\b/,
  /\bneither of (?:the above|these)\b/,
  /\bkhong (?:co )?(?:dap an|phuong an|lua chon) nao (?:o )?tren\b/,
  /\btat ca (?:cac )?(?:dap an|phuong an|lua chon) (?:o )?tren\b/,
  /\bkhong (?:dap an|phuong an|lua chon) nao dung\b/,
  /\btat ca (?:deu )?dung\b/,
  /^none of (?:a b c (?:or |and )?d(?: is true)?|the above is true)$/,
  /^(?:it is |it s )?impossible(?: to (?:determine|decide|know|tell|say|calculate|find out))?$/,
  /^(?:it )?(?:cannot|can not|can t) be (?:determined|decided|known|calculated)(?: khong xac dinh duoc)?$/,
  /^(?:we )?(?:cannot|can not|can t) (?:know|be sure|tell|calculate|make a conclusion)$/,
  /^(?:there is )?not enough information(?: to (?:be conclusive|determine|decide|answer))?$/,
  /^(?:the )?information is not sufficient(?: to (?:conclude|answer|find x))?$/,
  /^(?:some )?(?:other|another) (?:answer|number|digit|value)$/,
  /^(?:such a (?:colouring|coloring|division) is not possible|not possible to obtain this number)$/,
  /^(?:(?:it )?depends on (?:the year|the speed of rotation)|it cannot position the point o)$/,
  /^(?:khong the (?:xac dinh|ket luan|tinh duoc)|khong xac dinh duoc|khong du (?:thong tin|du kien))$/,
] as const;

function searchableChoiceText(value: string): string {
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
  const currentKey = typeof answer.otherChoiceKey === "string" && Object.hasOwn(choices, answer.otherChoiceKey)
    ? answer.otherChoiceKey
    : undefined;
  const candidates = Object.entries(choices)
    .filter(([, value]) => {
      const localized = value && typeof value === "object" && !Array.isArray(value)
        ? value as { en?: unknown; vi?: unknown }
        : undefined;
      return [value, localized?.en, localized?.vi].some((label) => {
        if (typeof label !== "string") return false;
        return [label, ...label.split(/\r?\n|\s*\/\s*/)].some((part) => {
          const text = searchableChoiceText(part);
          return catchAllChoicePatterns.some((pattern) => pattern.test(text));
        });
      });
    })
    .map(([key]) => key);
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1)
    return currentKey && candidates.includes(currentKey) ? currentKey : undefined;
  return currentKey;
}

export function normalizeOtherChoiceAnswer<T>(answer: T): T {
  if (!answer || typeof answer !== "object" || Array.isArray(answer)) return answer;
  const choice = answer as ChoiceAnswer;
  const detectedKey = detectOtherChoiceKey(choice);
  const currentKey = typeof choice.otherChoiceKey === "string" ? choice.otherChoiceKey : undefined;
  if (detectedKey === currentKey) return answer;
  const normalized = { ...choice };
  if (detectedKey) normalized.otherChoiceKey = detectedKey;
  else delete normalized.otherChoiceKey;
  return normalized as T;
}

export function normalizeGeneratedOtherChoice<
  T extends { question: { answer: ChoiceAnswer } },
>(generated: T): T {
  const answer = normalizeOtherChoiceAnswer(generated.question.answer);
  return answer === generated.question.answer
    ? generated
    : { ...generated, question: { ...generated.question, answer } };
}

