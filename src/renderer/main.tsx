import { createRoot } from "react-dom/client"
import { App } from "../app/renderer/App"
import "./styles.css"
import { ToastProvider } from "../shared/ui/Toast"
import { AuthProvider } from "../features/authentication/components/AuthContext"

// Use the same bounded browser worker as the interactive preview.
window.getgo.onDynamicValidation?.(async ({ record, quizSharedCode }) => {
  const { dynamicGenerationWorkerClient } = await import("../features/quiz-editor/components/dynamic-generation-worker-client");
  const diagnostics: string[] = [];
  for (let sample = 0; sample <= 30; sample++) {
    try {
      await dynamicGenerationWorkerClient.generate({
        record, quizSharedCode, original: sample === 0, validate: true,
      });
    } catch (error) {
      const label = sample === 0 ? "Original parameters" : `Random sample ${sample}`;
      diagnostics.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      if (sample > 0) break;
    }
  }
  return diagnostics.length ? { status: "error", diagnostics } : { status: "passed" };
});

createRoot(document.getElementById("root")!).render(<ToastProvider><AuthProvider><App /></AuthProvider></ToastProvider>)
