import { promises as fs } from "node:fs";
import path from "node:path";
import { currentQuizBuilderApiVersion, type ContestQuizQuestionRecord } from "../../../shared/domain/models.js";
import { competitionQuestionV2Schema, contentV2QuizSchema } from "../../topics/domain/content-v2.js";
import { codexQuestionGeneratorMarker } from "../domain/bulk-question-generation.js";
import { compileDynamicQuestion } from "./dynamic-question-compiler.js";
import { buildDynamicQuestionAiRequest, validateDynamicQuestionProposal } from "@tnp/getgo-logics/authoring";
import type { CodexCliAiProvider } from "./codex-cli-ai.js";
import { sanitizeQuestionForAi } from "../domain/ai-question-sanitizer.js";

async function questionFiles(directory: string) {
  return (await fs.readdir(path.join(directory, "questions")))
    .filter(name => /^q\d+\.json$/.test(name))
    .sort((left, right) => left.localeCompare(right, "en", { numeric: true }));
}

export async function hasCompleteV3DynamicQuestions(directory: string) {
  const files = await questionFiles(directory);
  if (!files.length) return false;
  for (const name of files) {
    const question = competitionQuestionV2Schema.parse(
      JSON.parse(await fs.readFile(path.join(directory, "questions", name), "utf8")),
    );
    if (!question.dynamic?.compiledJs?.trim()) return false;
  }
  return true;
}

export async function generateV3DynamicQuestions(
  directory: string, codex: CodexCliAiProvider, cancelled: () => boolean,
  update: (message: string, completed?: number, total?: number) => Promise<void>,
  activity?: (message: string) => void,
) {
  const quiz = contentV2QuizSchema.parse(JSON.parse(await fs.readFile(path.join(directory, "quiz.json"), "utf8")));
  if (quiz.type !== "competition-paper") return 0;
  const questions = path.join(directory, "questions");
  const files = await questionFiles(directory);
  if (!files.length) throw new Error("The v3 quiz has no imported questions.");
  let failures = 0;
  const context = {
    contestId: quiz.topicId, quizId: quiz.id, title: quiz.title,
    year: quiz.year, grade: quiz.grade, round: quiz.round,
    supportedLanguages: quiz.supportedLanguages, quizDirectory: directory,
  };
  for (let start = 0; start < files.length; start += 5) {
    if (cancelled()) break;
    const batch = await Promise.all(files.slice(start, start + 5).map(async name => {
      const file = path.join(questions, name);
      const raw = JSON.parse(await fs.readFile(file, "utf8"));
      return { file, raw, question: competitionQuestionV2Schema.parse(raw) };
    }));
    const missing = batch.filter(({ question }) => !question.dynamic);
    const proposals = new Map<string, unknown>();
    let batchError: unknown;
    if (missing.length) {
      const ids = missing.map(({ question }) => question.id);
      await update(`Generating dynamic code for batch ${ids.join(", ")}.`, start, files.length);
      try {
        const request = buildDynamicQuestionAiRequest({
          question: {}, context,
          instructions: "Generate each supplied static question independently. Match its original parameters and preserve essential assets. Inspect referenced assets in quizDirectory. Use a fixed template when variation is unsafe. Return each result with its matching questionId.",
        });
        const response = await codex.generate({
          ...request, promptCacheKey: "getgo-qb-v3-batch",
          payload: { ...request.payload, context: { ...context, questions: missing.map(({ question }) => ({
            questionId: question.id, ...sanitizeQuestionForAi(toRecord(question)),
          })) } },
          outputSchema: {
            type: "object", additionalProperties: false, required: ["questions"],
            properties: { questions: { type: "array", items: {
              type: "object", additionalProperties: false, required: ["questionId", "proposal"],
              properties: { questionId: { type: "string", enum: ids }, proposal: request.outputSchema },
            } } },
          },
        }, activity);
        const rows = (response.output as { questions?: { questionId: string; proposal: unknown }[] })?.questions;
        for (const row of Array.isArray(rows) ? rows : []) {
          if (proposals.has(row.questionId)) proposals.set(row.questionId, undefined);
          else proposals.set(row.questionId, row.proposal);
        }
      } catch (error) {
        batchError = error;
      }
    }
    for (const [offset, { file, raw, question }] of batch.entries()) {
    if (cancelled()) break;
    const index = start + offset;
    const id = question.id;
    try {
      if (question.dynamic?.compiledJs?.trim()) {
        await update(`Kept existing dynamic code for ${id}.`, index + 1, files.length);
        continue;
      }
      if (!question.dynamic && batchError) throw batchError;
      const record = toRecord(question);
      const proposal = question.dynamic ?? validateDynamicQuestionProposal(proposals.get(id));
      if (cancelled()) break;
      const { paramsGeneratorTs, questionGeneratorTs, originParamsTs, explanationGeneratorTs } = proposal;
      const code = {
        paramsGeneratorTs: paramsGeneratorTs.includes(codexQuestionGeneratorMarker) ? paramsGeneratorTs : `${codexQuestionGeneratorMarker}\n${paramsGeneratorTs}`,
        questionGeneratorTs, originParamsTs, explanationGeneratorTs,
      };
      const compiledJs = await compileDynamicQuestion({ ...record, advancedDynamic: code });
      if (cancelled()) break;
      const next = {
        ...raw, authoringMode: "advanced-dynamic",
        dynamic: { ...code, compiledJs, quizBuilderApiVersion: currentQuizBuilderApiVersion },
      };
      competitionQuestionV2Schema.parse(next);
      await fs.writeFile(file + ".tmp", JSON.stringify(next, null, 2) + "\n");
      await fs.rename(file + ".tmp", file);
      await update(`Saved compiled dynamic code for ${id}.`, index + 1, files.length);
    } catch (error) {
      if (cancelled()) break;
      failures++;
      await update(`Review ${id}: dynamic generation failed. Static question retained. ${error instanceof Error ? error.message : String(error)}`, index + 1, files.length);
    }
    }
  }
  return failures;
}

function toRecord(question: ReturnType<typeof competitionQuestionV2Schema.parse>): ContestQuizQuestionRecord {
  return {
    question_no: Number(question.id.slice(1)), category: question.category,
    text_en: question.text.en, text_vn: question.text.vi, image_datas: question.assets,
    answer: question.answer, explanation: question.explanation, aiInstruction: question.aiInstruction,
  };
}
