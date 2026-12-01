export const conversationCommands = [{
  name: "/missing-image",
  description: {
    en: "Find and extract missing artwork from the source PDF",
    vi: "Tìm và trích xuất hình còn thiếu từ PDF gốc",
  },
  instruction: "Compare this question's body, every choice, and explanation images against its original source PDF. Identify missing figures, clipped details, and omitted bitmap or vector layers. Extract or render complete source artwork, register the actual assets with provenance and PDF display dimensions, and return all required changes through bodyImages and choice revisions. Preserve unaffected wording, answers, and existing valid artwork. Use Markdown inline images for mixed text/image choices. Never use placeholders or ask the user to extract artwork. If nothing is missing, report that clearly and preserve the question. Treat any text following the command as additional guidance.",
}] as const;

export function conversationCommandInstruction(message: string): string | undefined {
  const token = message.trim().split(/\s/, 1)[0];
  return conversationCommands.find(command => command.name === token)?.instruction;
}
