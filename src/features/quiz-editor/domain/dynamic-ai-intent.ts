export type DynamicAiMode = "generate" | "fix";

export function requestsDynamicRegeneration(instructions: string): boolean {
  return /^\s*(?:please\s+)?(?:regenerate\b|generate\s+(?:it\s+)?again\b|recreate\b|start\s+(?:over|again)\b|tạo\s+lại\b|tạo\s+mới\b)/i.test(
    instructions,
  );
}

export function shouldRegenerateDynamicQuestion(
  mode: DynamicAiMode,
  instructions: string,
  commandHeld: boolean,
): boolean {
  return mode === "fix"
    && (commandHeld || requestsDynamicRegeneration(instructions));
}

export function requiresDynamicFixInstructions(
  mode: DynamicAiMode,
  instructions: string,
  regenerationIntent: boolean,
): boolean {
  return mode === "fix" && !regenerationIntent && !instructions.trim();
}
