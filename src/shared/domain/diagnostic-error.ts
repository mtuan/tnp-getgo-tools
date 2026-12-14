export type DiagnosticError = {
  name: string;
  message: string;
  stack?: string;
  cause?: DiagnosticError;
};

export function describeDiagnosticError(value: unknown, depth = 0): DiagnosticError {
  const fields = (typeof value === "object" && value !== null)
    ? value as Partial<Error>
    : undefined;
  const name = typeof fields?.name === "string" ? fields.name.slice(0, 120) : "Error";
  const message = typeof fields?.message === "string" ? fields.message
    : typeof value === "string" ? value
    : value === null || typeof value !== "object" ? String(value)
    : "A non-Error object was thrown.";
  return {
    name,
    message: message.slice(0, 2_000),
    stack: typeof fields?.stack === "string" ? fields.stack.slice(0, 8_000) : undefined,
    cause: depth < 2 && fields?.cause !== undefined
      ? describeDiagnosticError(fields.cause, depth + 1)
      : undefined,
  };
}
