/** An IPC error's own message, without Electron's "Error invoking remote method" prefix. */
export const errorMessage = (cause: unknown) => cause instanceof Error
  ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
  : String(cause);
