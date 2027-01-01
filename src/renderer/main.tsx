import { createRoot } from "react-dom/client"
import { App } from "../app/renderer/App"
import "./styles.css"
import { applyColorTheme, readColorTheme } from "../features/settings/domain/color-theme-preference"
import { ToastProvider } from "../shared/ui/Toast"
import { AuthProvider } from "../features/authentication/components/AuthContext"

// Apply the saved color theme before the first render so pages never flash the default accent.
applyColorTheme(readColorTheme())

// Use the same bounded browser worker as the interactive preview.
const randomValidationSamples = 200;
window.getgo.onDynamicValidation?.(async ({ record, quizSharedCode, matchStaticExplanation, requireExactOrigin, ignoreExplanation, requireMovingAnswer, sampleVariants }) => {
  const { dynamicGenerationWorkerClient } = await import("../features/quiz-editor/components/dynamic-generation-worker-client");
  const { dynamicVariantDefects, stuckAnswerDefect } = await import("../features/quiz-editor/domain/dynamic-variant-checks");
  const diagnostics: string[] = [];
  if (record.advancedDynamic) {
    const { oneTemplateDefects } = await import("../features/quiz-editor/domain/dynamic-one-template");
    diagnostics.push(...oneTemplateDefects(record.advancedDynamic));
  }
  const variants: unknown[] = [];
  const draws: Parameters<typeof stuckAnswerDefect>[0] = [];
  // Both passes exercise many random draws, because a generator must give a valid question for every draw, not only
  // for the original numbers (/update-explanation runs only the explanation pass).
  const samples = Math.max(randomValidationSamples, sampleVariants ?? 0);
  let origin: Parameters<typeof dynamicVariantDefects>[1] | undefined;
  for (let sample = 0; sample <= samples; sample++) {
    try {
      const generated = await dynamicGenerationWorkerClient.generate({
        record, quizSharedCode, original: sample === 0, validate: !matchStaticExplanation || sample > 0, requireExactOrigin, ignoreExplanation,
      });
      if (sample === 0) origin = generated.question;
      if (matchStaticExplanation && sample === 0) {
        const { explanationDifferences } = await import('../features/quiz-editor/domain/question-comparison');
        const differences = explanationDifferences(generated.question.explanation, record.explanation);
        if (differences.length) throw new Error(`Dynamic explanation differs from Static: ${differences.map(({ path }) => path).join(', ')}`);
      }
      if (sample > 0 && origin) {
        const defects = dynamicVariantDefects(generated.question, origin);
        if (defects.length) throw new Error(`Invalid random variant: ${defects.join("; ")}. Every draw must give a valid question with exactly one correct answer; derive the parameters from the puzzle's conditions.`);
        if (requireMovingAnswer) draws.push(generated.question);
        if (variants.length < (sampleVariants ?? 0)) variants.push(generated.question);
      }
    } catch (error) {
      const label = sample === 0 ? "Original parameters" : `Random sample ${sample}`;
      diagnostics.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      if (sample > 0) break;
    }
  }
  const stuck = diagnostics.length ? undefined : stuckAnswerDefect(draws);
  if (stuck) diagnostics.push(stuck);
  return diagnostics.length ? { status: "error", diagnostics } : { status: "passed", ...(variants.length ? { variants } : {}) };
});

createRoot(document.getElementById("root")!).render(<ToastProvider><AuthProvider><App /></AuthProvider></ToastProvider>)
