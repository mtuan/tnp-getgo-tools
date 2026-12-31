import type { DiagnosticError } from "../../../shared/domain/diagnostic-error";
import type { ContestQuizQuestionRecord } from "../../../shared/domain/models";
import type { GeneratedQuestion } from "./question-service";

export type DynamicGenerationInput = {
  record: ContestQuizQuestionRecord;
  original: boolean;
  validate?: boolean;
  requireExactOrigin?: boolean;
  /** The explanation is not part of this check. */
  ignoreExplanation?: boolean;
  quizSharedCode: string;
};

export type DynamicGenerationWorkerRequest = DynamicGenerationInput & {
  id: number;
};

export type DynamicGenerationWorkerResponse =
  | { id: number; ok: true; generated: GeneratedQuestion }
  | { id: number; ok: false; error: DiagnosticError; phase: "generation" | "validation" };
