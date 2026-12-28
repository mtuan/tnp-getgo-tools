import type { QuizQuestionRecord } from "../../../shared/domain/models.js";
import { errorMessage } from "../../source-sites/components/error-message.js";

/** Told about each question a batch could not save, so the other questions are still saved. */
export type QuestionSaveFailure<Record = QuizQuestionRecord> = (record: Record, message: string) => void;

/** Why a question could not be saved, in one line: schema errors arrive as a JSON list of issues. */
export function questionSaveErrorMessage(cause: unknown): string {
  const message = errorMessage(cause).replace(/^(?:Zod)?Error: /, "");
  try {
    const issues = JSON.parse(message) as Array<{ path?: Array<string | number>; message?: string }>;
    if (!Array.isArray(issues) || !issues.length) return message;
    return issues.map(issue => [issue.path?.join("."), issue.message].filter(Boolean).join(": ")).join("; ");
  } catch {
    return message;
  }
}

/**
 * Prepares questions in parallel, then writes them one at a time. With `onFailure`, a question that cannot be prepared
 * or written is reported and left as it is; without it, the first failure stops the batch.
 */
export async function saveQuestionBatch<Record, Prepared, Saved>({ records, prepare, write, onFailure }: {
  records: Record[];
  prepare(record: Record): Promise<Prepared>;
  write(prepared: Prepared): Promise<Saved>;
  onFailure?: QuestionSaveFailure<Record>;
}): Promise<Saved[]> {
  const attempt = async <Value,>(record: Record, work: () => Promise<Value>) => {
    try {
      return { value: await work() };
    } catch (cause) {
      if (!onFailure) throw cause;
      onFailure(record, questionSaveErrorMessage(cause));
      return null;
    }
  };
  const prepared = await Promise.all(records.map(record => attempt(record, () => prepare(record))));
  const saved: Saved[] = [];
  for (const [index, item] of prepared.entries()) {
    const result = item && await attempt(records[index], () => write(item.value));
    if (result) saved.push(result.value);
  }
  return saved;
}
