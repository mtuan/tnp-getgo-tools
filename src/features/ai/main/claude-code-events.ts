export type ClaudeResult = {
  isError: boolean;
  message: string;
  sessionId?: string;
  structuredOutput?: unknown;
};

/** Reads `claude -p --output-format stream-json` events, reporting progress and keeping the final result. */
export class ClaudeEventCollector {
  private remainder = "";
  result?: ClaudeResult;

  constructor(private readonly onActivity?: (message: string) => void) {}

  push(chunk: string) {
    const lines = `${this.remainder}${chunk}`.split("\n");
    this.remainder = lines.pop() ?? "";
    for (const line of lines) this.inspect(line);
  }

  flush() {
    this.inspect(this.remainder);
    this.remainder = "";
  }

  private inspect(line: string) {
    let event: Record<string, unknown>;
    try { event = JSON.parse(line) as Record<string, unknown>; }
    catch { return; }
    if (event.type === "system" && event.subtype === "init") this.onActivity?.("Claude Code started processing the request.");
    if (event.type === "assistant") this.reportTools(event.message);
    if (event.type !== "result") return;
    const message = typeof event.result === "string" ? event.result
      : Array.isArray(event.errors) ? event.errors.map(String).join("\n")
      : typeof event.subtype === "string" ? event.subtype : "";
    this.result = {
      isError: event.is_error === true || (typeof event.subtype === "string" && event.subtype.startsWith("error")),
      message,
      sessionId: typeof event.session_id === "string" ? event.session_id : undefined,
      structuredOutput: event.structured_output ?? undefined,
    };
    this.onActivity?.("Claude Code finished processing the request.");
  }

  private reportTools(message: unknown) {
    const content = message && typeof message === "object" ? (message as Record<string, unknown>).content : undefined;
    if (!Array.isArray(content)) return;
    for (const item of content) {
      if (item && typeof item === "object" && item.type === "tool_use" && typeof item.name === "string")
        this.onActivity?.(`Claude Code used the ${item.name} tool.`);
    }
  }
}

/** Parses the final reply as JSON, tolerating Markdown fences or a short lead-in around the object. */
export function parseClaudeJsonOutput(text: string): unknown {
  const trimmed = text.trim();
  try { return JSON.parse(trimmed); }
  catch { /* fall through to tolerant parsing */ }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) {
    try { return JSON.parse(fenced[1]); }
    catch { /* fall through */ }
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("No JSON object found in Claude Code's reply.");
  return JSON.parse(trimmed.slice(start, end + 1));
}
