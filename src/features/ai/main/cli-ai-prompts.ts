import { promises as fs } from "node:fs";
import path from "node:path";
import type { GetGoStructuredAiRequest } from "@tnp/getgo-logics/authoring";
import { findConversationCommand, fixStaticQuestionCommand, verifyStaticAnswerCommand } from "../domain/conversation-commands.js";
import { aiSkillModulesFor, aiSkillText, withoutSkillReferences } from "./ai-skill.js";

export const onDemandValidationPolicy = [
  "Do not run tests, typechecks, builds, linters, repository-wide validators, catalog checks, publish dry-runs, or other broad verification commands unless the administrator explicitly requests that exact check in the latest instruction.",
  "This restriction overrides automatic validation or completion checklists from repository instructions and skills for this spawned AI task.",
  "Do not probe a validation command with --help when that command may execute validation. For ordinary edits, inspect only the affected files and perform narrowly targeted, non-build checks required to ensure the returned proposal is internally consistent.",
].join("\n");

export function withOnDemandValidationPolicy(prompt: string): string {
  return `${prompt}\n\n${onDemandValidationPolicy}`;
}

export type CliAiPrompts = {
  focusedFix: boolean;
  imagePaths: string[];
  initialPrompt: string;
  taskPrompt: string;
  continuationPrompt: string;
};

/** Builds the provider-neutral prompts and image files shared by the Codex and Claude Code CLI providers. */
const conversionSkillFiles = ["SKILL.md", "references/code-map.md"]
const inlinedSkills = new Map<string, Promise<string>>()

/**
 * The conversion skill and its code map as prompt text, read once per Tools run. An unattended caller sets
 * context.inlineConversionSkill so the AI starts with the skill instead of spending a tool round reading it.
 */
function inlinedConversionSkill(workspacePath: string): Promise<string> {
  const directory = path.join(workspacePath, ".codex/skills/getgo-convert-static-quiz")
  let text = inlinedSkills.get(directory)
  if (!text) {
    text = Promise.all(conversionSkillFiles.map(async file =>
      `<skill-file path=".codex/skills/getgo-convert-static-quiz/${file}">\n${await fs.readFile(path.join(directory, file), "utf8")}\n</skill-file>`))
      .then(files => [
        "The getgo-convert-static-quiz skill and its code map are included below. Do not read these files again; read only the helper code or examples a fix needs.",
        ...files,
      ].join("\n"))
    text.catch(() => inlinedSkills.delete(directory))
    inlinedSkills.set(directory, text)
  }
  return text
}

const chatSolveKeys = new Set(["getgo-static-revision-v1", "getgo-static-answer-v1", "getgo-static-answer-verify-v1"]);

/**
 * Requests that think longer than the person's own CLI default: answer checks, and requests from a question's chat that
 * solve it or write its answer or explanation. Only a chat sends the turns so far, so unattended jobs keep their effort.
 * Formatting and image commands have their own keys; in the Dynamic chat only the solving commands count.
 */
export function needsHighEffort(request: Pick<GetGoStructuredAiRequest, "promptCacheKey" | "payload">): boolean {
  if (request.promptCacheKey.startsWith("getgo-answer-check")) return true;
  const { context, administratorInstructions } = request.payload as { context?: Record<string, unknown>; administratorInstructions?: unknown };
  if (Array.isArray(context?.conversation)) return chatSolveKeys.has(request.promptCacheKey);
  const command = findConversationCommand(String(administratorInstructions ?? ""));
  return Array.isArray(context?.recentConversation) && (command === fixStaticQuestionCommand || command === verifyStaticAnswerCommand);
}

export async function prepareCliAiPrompts(request: GetGoStructuredAiRequest, temporaryDirectory: string, workspacePath?: string): Promise<CliAiPrompts> {
  const isFix = request.promptCacheKey.startsWith("getgo-qb-fix");
  const isStaticRevision = request.promptCacheKey.startsWith("getgo-static-revision");
  const isStaticAnswer = isStaticRevision || request.promptCacheKey.startsWith("getgo-static-answer");
  const payloadContext = (request.payload as Record<string, unknown>).context;
  const interactiveDynamic = (payloadContext as Record<string, unknown> | undefined)?.dynamicCodeConversation === true;
  const conversationOnly = request.promptCacheKey === "getgo-qb-chat-v1";
  const focusedFix = (isFix || conversationOnly) && interactiveDynamic;
  const reviewInstructions = [
    "$getgo-convert-static-quiz",
    "This is an interactive edit explicitly requested by a human reviewer. Apply the latest administrator instruction, including requested image-dependent parameterization.",
    "Inspect the attached source images when the request depends on them. You may establish diagram facts such as shape membership and counts from that evidence and encode a verified model for the requested variants. Keep the original preview faithful to the source. Do not invent unseen facts. If the image is ambiguous, identify the specific missing information in the response.",
    "The unattended rule against inferring image geometry does not prohibit this user-directed image interpretation. Follow the existing skill, conventions, relevant repository examples, QuizBuilder helpers, and the required output schema. Do not replace the requested variation with a fixed question merely because the image is static.",
    "Do not edit repository files. Return the structured proposal. Explain the implemented change and any unresolved limitation accurately.",
  ].join("\n");
  const rawImagePaths = payloadContext && typeof payloadContext === "object" && !Array.isArray(payloadContext)
    ? (payloadContext as Record<string, unknown>).imagePaths
    : undefined;
  const imagePaths = Array.isArray(rawImagePaths)
    ? rawImagePaths.filter((value): value is string => typeof value === "string")
    : [];
  const attachments = (payloadContext as Record<string, unknown> | undefined)?.attachedImages;
  if (Array.isArray(attachments)) {
    if (attachments.length > 4) throw new Error("At most four image attachments are supported.");
    for (const [index, attachment] of attachments.entries()) {
      const match = typeof attachment === "string" && attachment.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!match || match[2].length > 14 * 1024 * 1024) throw new Error("Invalid AI image attachment.");
      const filename = path.join(temporaryDirectory, `attachment-${index}.${match[1]}`);
      await fs.writeFile(filename, Buffer.from(match[2], "base64"));
      imagePaths.push(filename);
    }
  }
  const questionDataOnly = (payloadContext as Record<string, unknown> | undefined)?.questionDataOnly === true;
  const sourceOnly = (payloadContext as Record<string, unknown> | undefined)?.sourceOnly === true;
  const initialPrompt = [
    ...(isStaticAnswer && questionDataOnly ? [
      "Use only the question data in this prompt and the attached image files. Do not read skills, the source PDF, extraction files or other repository files, and do not run commands.",
    ] : isStaticAnswer ? ["$getgo-pdf-quiz-import",
      "Read and follow the current import rules for this request. Its image completeness, sibling consistency, display geometry, provenance and Markdown requirements are mandatory acceptance criteria. A requested fix must be implemented in the returned proposal, not deferred in aiResponse. Inspect every sibling image choice, including unchanged choices; return all required dimensioned references. Preserve explicit user sizing. Keep author-facing responses concise and describe the actual proposal, not a hypothetical future correction."] : ["$getgo-convert-static-quiz"]),
    ...(isStaticAnswer ? [
      isStaticRevision
        ? "Revise this selected static quiz question according to the administrator instructions. Use the attached image files as source evidence."
        : "Solve this selected static quiz question. Use the attached image files as primary question evidence when present.",
      "Return the response and proposal required by the output schema. When context.conversationMode is true, follow context.assetWorkflow: you may create the requested image assets and their provenance in the specified quiz directories, but never edit question JSON files. Otherwise do not edit repository files.",
    ] : [
    "This is a shared, quiz-scoped dynamic-question authoring session. Keep the inspected repository conventions and quiz context available for later selected questions in this same session.",
    isFix
      ? "Fix the existing dynamic-question proposal below according to the administrator's instructions and supplied diagnostics."
      : "Generate a read-only dynamic-question proposal for the first selected question below.",
    isFix
      ? "Preserve correct existing behavior and change only what is required to resolve the requested problem."
      : "The administrator explicitly requested conversion of this selected question, including it when it is image-dependent; preserve every image asset reference and do not infer image geometry.",
    "Follow the named skill and the supplied GetGo generation contract. Inspect repository code and nearby questions when useful.",
    (payloadContext as Record<string, unknown> | undefined)?.conversationMode
      ? "Create only requested assets and their provenance inside context.quizDirectory. Never edit question JSON or unrelated files. Return the conversation reply and proposed question changes using the JSON schema."
      : "Do not edit, create, delete, or format any repository file. Return only the JSON proposal required by the output schema.",
    ]),
    "",
    request.systemPrompt,
    "",
    JSON.stringify(request.payload),
  ].join("\n");
  // The GetGo AI rules (core + this task's module) go into every prompt when the workspace has them; otherwise the
  // older per-skill references below stay in effect.
  const aiRules = await aiSkillText(workspacePath, aiSkillModulesFor(request.promptCacheKey, { questionDataOnly: questionDataOnly || sourceOnly }));
  const inlineSkill = !aiRules && conversationOnly && workspacePath
    && (payloadContext as Record<string, unknown> | undefined)?.inlineConversionSkill === true
    ? await inlinedConversionSkill(workspacePath).catch(() => "")
    : ""
  const basePrompt = (conversationOnly
    ? [...(inlineSkill ? [inlineSkill] : []), request.systemPrompt, "Answer directly from the supplied code and conversation when sufficient. Repository inspection and the conversion skill apply when implementing a requested code edit. For image questions, inspect the attached evidence. Return the JSON response.", JSON.stringify(request.payload)].join("\n")
    : interactiveDynamic
    ? [reviewInstructions, isFix ? "Make a focused edit to the current code." : "Regenerate from the supplied static question.", request.systemPrompt, JSON.stringify(request.payload)].join("\n")
    : sourceOnly
    ? [request.systemPrompt, "Use only the supplied question data, context.sourcePages when provided, and the explicitly attached images. This is the source for this exact PDF. Do not run commands, search folders, read skills, or consult other papers.", JSON.stringify(request.payload)].join("\n")
    : request.promptCacheKey.startsWith("getgo-pdf-reimport")
    ? ["$getgo-pdf-quiz-import", request.systemPrompt, JSON.stringify(request.payload)].join("\n")
    : request.promptCacheKey === "getgo-qb-v3-batch"
      ? ["$getgo-convert-static-quiz", "Generate one proposal per question in context.questions. Return only the batch JSON schema. Do not edit repository files.", request.systemPrompt, JSON.stringify(request.payload)].join("\n")
    : initialPrompt);
  const taskPrompt = withOnDemandValidationPolicy(aiRules ? `${aiRules}\n\n${withoutSkillReferences(basePrompt)}` : basePrompt);
  const continuationPrompt = withOnDemandValidationPolicy(conversationOnly ? [
    "Continue this session with the next Dynamic conversation turn. It may be about a different question: treat it independently and use only the code and question below as its source. The conversion skill, helper code and repository findings you already read in this session still apply; do not read them again unless this turn needs something new.",
    request.systemPrompt,
    JSON.stringify(request.payload),
  ].join("\n") : [
    isFix
      ? "Fix this existing dynamic-question proposal using the established skill, repository findings, and generation contract from this quiz session."
      : "Generate a proposal for the next selected question in this quiz using the established skill, repository findings, and generation contract from this session.",
    isFix
      ? "Apply the administrator's instructions and supplied diagnostics, preserve correct behavior, and return only the required JSON fix proposal."
      : "Treat this question independently. Do not use an earlier generated proposal as a precedent. Preserve image references and return only the required JSON proposal.",
    JSON.stringify(request.payload),
  ].join("\n"));
  return { focusedFix, imagePaths, initialPrompt, taskPrompt, continuationPrompt };
}
