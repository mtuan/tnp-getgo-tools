export type AiRequestSnapshot = {
  operation: "generate" | "regenerate" | "fix";
  instructions: string;
  regenerate: boolean;
  startedAt: string;
  durationMs: number;
};

export type LastAiAttemptError = {
  message: string;
  detail: string;
  request: AiRequestSnapshot;
};

const storagePrefix = "getgo:last-ai-attempt:v1";

export function lastAiAttemptStorageKey(
  context: Record<string, unknown>,
  questionNo: string | number,
): string {
  const topic = typeof context.topicId === "string" ? context.topicId : "topic";
  const quiz = typeof context.quizId === "string" ? context.quizId : "quiz";
  return [storagePrefix, topic, quiz, String(questionNo)]
    .map(encodeURIComponent)
    .join(":");
}

function isLastAiAttemptError(value: unknown): value is LastAiAttemptError {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const attempt = value as Record<string, unknown>;
  const request = attempt.request;
  return typeof attempt.message === "string"
    && typeof attempt.detail === "string"
    && Boolean(request)
    && typeof request === "object"
    && !Array.isArray(request)
    && ["generate", "regenerate", "fix"].includes(
      String((request as Record<string, unknown>).operation),
    )
    && typeof (request as Record<string, unknown>).instructions === "string"
    && typeof (request as Record<string, unknown>).regenerate === "boolean"
    && typeof (request as Record<string, unknown>).startedAt === "string"
    && typeof (request as Record<string, unknown>).durationMs === "number";
}

export function loadLastAiAttempt(key: string): LastAiAttemptError | null {
  try {
    const stored = window.localStorage.getItem(key);
    if (!stored) return null;
    const value: unknown = JSON.parse(stored);
    return isLastAiAttemptError(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveLastAiAttempt(
  key: string,
  attempt: LastAiAttemptError,
): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(attempt));
  } catch {
    /* A storage failure must not hide the in-memory result. */
  }
}

export function clearLastAiAttempt(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* The applied result remains available through the question history. */
  }
}
