import { describeDiagnosticError } from "../../../shared/domain/diagnostic-error";
import { questionContentDifferences, questionContentMatchResult } from "../domain/question-comparison";
import { formatAuthoringChoice, questionService } from "./question-service";
import type {
  DynamicGenerationWorkerRequest,
  DynamicGenerationWorkerResponse,
} from "./dynamic-generation-worker-protocol";

self.onmessage = async (event: MessageEvent<DynamicGenerationWorkerRequest>) => {
  let response: DynamicGenerationWorkerResponse;
  let phase: "generation" | "validation" = "generation";
  try {
    const generated = await questionService.generateDynamicInProcess(
      event.data.record,
      event.data.original,
      event.data.quizSharedCode,
    );
    phase = "validation";
    if (event.data.validate && !generated.question?.answer?.type)
      throw new Error("Generated question has no answer type.");
    if (event.data.validate && event.data.original) {
      const original = questionService.loadStatic(event.data.record).question;
      const compared = event.data.ignoreExplanation ? { ...generated.question, explanation: original.explanation } : generated.question;
      const match = questionContentMatchResult(compared, original, formatAuthoringChoice);
      if (event.data.requireExactOrigin ? !match.english || !match.vietnamese
        : !match.english && !match.vietnamese && !match.presentationOnly) {
        const differences = questionContentDifferences(compared, original, formatAuthoringChoice)
          .slice(0, 8).map(({ path, dynamicValue, staticValue }) =>
            `${path}: expected ${String(JSON.stringify(staticValue)).slice(0, 400)}, got ${String(JSON.stringify(dynamicValue)).slice(0, 400)}`);
        throw new Error(`Original parameters did not reproduce the static question. ${differences.join("\n")}`);
      }
    }
    response = { id: event.data.id, ok: true, generated };
  } catch (cause) {
    response = {
      id: event.data.id,
      ok: false,
      error: describeDiagnosticError(cause),
      phase,
    };
  }
  self.postMessage(response);
};
