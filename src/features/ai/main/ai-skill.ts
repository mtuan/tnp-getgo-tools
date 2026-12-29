import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * The one GetGo AI rule set (`.codex/skills/getgo-ai`): a shared core in SKILL.md plus one module per task. Every AI
 * request on quiz content gets the core and its task's module as prompt text, whichever provider runs it (Codex,
 * Claude Code or OpenAI), so every task and provider works from the same rules without reading files.
 */
export const aiSkillDirectory = ".codex/skills/getgo-ai";

export type AiSkillModule = "import" | "solve" | "answer-check" | "normalize" | "dynamic";

const moduleFiles: Record<AiSkillModule, string[]> = {
  import: ["references/import.md", "references/source-content.md"],
  solve: ["references/solve.md", "references/explanation-figures.md"],
  "answer-check": ["references/answer-check.md"],
  normalize: ["references/normalize.md"],
  dynamic: ["references/dynamic.md", "references/code-map.md", "references/explanation-figures.md"],
};

/**
 * The modules a request needs, from its prompt cache key. Unknown keys get the core alone. A Static solve or revision
 * that may work on the question's source artwork also gets the import module; a question-data-only one does not.
 */
export function aiSkillModulesFor(promptCacheKey: string, options: { questionDataOnly?: boolean } = {}): AiSkillModule[] {
  const key = promptCacheKey;
  if (/^getgo-(pdf-reimport|pdf-symbols|pdf-scan|pdf-pasted|detect-contexts|static-revision-image)/.test(key)) return ["import"];
  if (/^getgo-(pdf-solve|pdf-context-translate|static-answer-verify|check-question-answers|translate-choices)/.test(key)) return ["solve"];
  if (/^getgo-answer-check/.test(key)) return ["answer-check"];
  if (/^getgo-static-(answer|revision)/.test(key)) return options.questionDataOnly ? ["solve"] : ["solve", "import"];
  if (/^getgo-format-static/.test(key)) return ["normalize"];
  if (key === "getgo-qb-chat-v1") return ["solve", "dynamic"];
  if (/^getgo-qb-/.test(key)) return ["dynamic"];
  return [];
}

const cache = new Map<string, Promise<string | undefined>>();

/**
 * SKILL.md and the modules' files as prompt text, read once per Tools run. Undefined when the workspace has no
 * getgo-ai skill, so callers keep their previous behaviour.
 */
export function aiSkillText(workspacePath: string | undefined, modules: readonly AiSkillModule[]): Promise<string | undefined> {
  if (!workspacePath) return Promise.resolve(undefined);
  const directory = path.join(workspacePath, aiSkillDirectory);
  const files = [...new Set(["SKILL.md", ...modules.flatMap(module => moduleFiles[module])])];
  const key = `${directory}\n${files.join("\n")}`;
  let text = cache.get(key);
  if (!text) {
    text = (async () => {
      const core = await fs.readFile(path.join(directory, "SKILL.md"), "utf8").catch(() => undefined);
      if (core === undefined) return undefined;
      const parts = await Promise.all(files.map(async file => {
        const content = file === "SKILL.md" ? core : await fs.readFile(path.join(directory, file), "utf8");
        return `<skill-file path="${aiSkillDirectory}/${file}">\n${content.trim()}\n</skill-file>`;
      }));
      return [
        `The GetGo AI rules (the getgo-ai skill: its core and the module${modules.length === 1 ? "" : "s"} for this task) are included below. Follow them within the limits of this request. Do not read these files again.`,
        ...parts,
      ].join("\n");
    })();
    text.catch(() => cache.delete(key));
    cache.set(key, text);
  }
  return text;
}

/** A Codex skill reference (`$getgo-…`) in a prompt that already includes the GetGo AI rules. */
export function withoutSkillReferences(prompt: string): string {
  return prompt.replace(/\$getgo-[a-z0-9-]+/g, "Apply the GetGo AI rules included above.");
}

/** `prompt` with the GetGo AI rules for its request in front, when the workspace has them. */
export async function withAiSkill(prompt: string, workspacePath: string | undefined, promptCacheKey: string): Promise<{ prompt: string; included: boolean }> {
  const text = await aiSkillText(workspacePath, aiSkillModulesFor(promptCacheKey));
  return text ? { prompt: `${text}\n\n${withoutSkillReferences(prompt)}`, included: true } : { prompt, included: false };
}
