import { needsPdfSourceReview } from "./pdf-import-tolerance.js";
import { promises as fs } from "node:fs";
import path from "node:path";
import { currentQuizBuilderApiVersion, type ContestQuizQuestionRecord } from "../../../shared/domain/models.js";
import { competitionQuestionV2Schema, contentV2QuizSchema, contentV2TopicSchema } from "../../topics/domain/content-v2.js";
import { codexQuestionGeneratorMarker } from "../domain/bulk-question-generation.js";
import { compileDynamicQuestion } from "./dynamic-question-compiler.js";
import { buildDynamicQuestionAiRequest, GetGoDynamicQuestionAiService, validateDynamicQuestionProposal } from "@tnp/getgo-logics/authoring";
import { repairLatexEscapes, repairProposalLatexEscapes } from "../domain/latex-escape-repair.js";
import type { DynamicPreviewValidator } from "./dynamic-preview-validation.js";
import type { CliAiProvider } from "./cli-ai-provider.js";
import { sanitizeQuestionForAi } from "../domain/ai-question-sanitizer.js";
import { questionHasImages } from "./answer-verification-jobs.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import { loadAiSharedContext, sharedContextImageReferences } from "./question-shared-context.js";

const fixedImageParams = "() => ({})";

function fixedImageSource(record: ContestQuizQuestionRecord) {
  const { explanation, aiInstruction, ...question } = record;
  // The runtime applies the same preview normalization as Static.
  return {
    paramsGeneratorTs: fixedImageParams,
    originParamsTs: "{}",
    questionGeneratorTs: `() => (${JSON.stringify(question)})`,
    explanationGeneratorTs: `() => (${JSON.stringify(explanation ?? {})})`,
  };
}

/** True when a picture is one of the answer choices: such questions keep a fixed template. */
function hasPictureChoices(record: ContestQuizQuestionRecord) {
  const choices = (record.answer as { choices?: Record<string, unknown> } | undefined)?.choices ?? {};
  return Object.values(choices).some(value => typeof value === "string" && /asset:/.test(value));
}

/** Absolute files of the images a question shows, for the AI to look at. */
function questionImageFiles(directory: string, record: ContestQuizQuestionRecord) {
  const references = [...(Array.isArray(record.image_datas) ? record.image_datas as unknown[] : []), ...[record.text_en, record.text_vn].flat()
    .flatMap(text => typeof text === "string" ? Array.from(text.matchAll(/\((asset:[^\s)]+)\)/g), match => match[1]) : [])];
  return [...new Set(references.flatMap(reference => {
    if (typeof reference !== "string" || !reference.startsWith("asset:")) return [];
    const file = imageAssetPath(reference);
    return file && file === path.basename(file) ? [path.join(directory, "assets", file)] : [];
  }))];
}

const imageQuestionInstructions = "Some questions show images; their files are attached and listed per question in imageFiles. Every variant must keep each image reference exactly as in Static, in the same place. Randomize a question with images only when its images are decorative, i.e. the image shows no number, count, length, label, position or shape that the question or answer depends on. When an image shows data the answer depends on, keep everything as in Static except the order of the choices.";

/** What still varies when nothing else can: the choice order. */
const shuffleInstructions = "When no value can safely vary in a text_choice question, still vary the order of its choices: build the answer in paramsGeneratorTs with QB.answer.choice, build the Static order in originParamsTs with QB.answer.fixedChoice, and read every choice letter in the explanation from the answer parameter. A catch-all option such as None of the above stays last, also when it is correct. Use a fixed template (paramsGeneratorTs \"() => ({})\") that reproduces Static exactly only when the choices name letters, are comparison signs or are pictures, when the text, image or explanation depends on their order, or when the question has no choices.";

async function questionFiles(directory: string) {
  return (await fs.readdir(path.join(directory, "questions")))
    .filter(name => /^q\d+\.json$/.test(name))
    .sort((left, right) => left.localeCompare(right, "en", { numeric: true }));
}

/** The quiz fields of a V3 quiz folder: legacy quiz.json, or the fields of a folder manifest.json. */
async function readV3QuizFields(directory: string): Promise<unknown> {
  const legacy = await fs.readFile(path.join(directory, "quiz.json"), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (legacy !== null) return JSON.parse(legacy);
  const manifest = JSON.parse(await fs.readFile(path.join(directory, "manifest.json"), "utf8"));
  if (manifest?.type !== "quiz") throw new Error(`${path.join(directory, "manifest.json")} is not a quiz manifest.`);
  return manifest.fields;
}

async function topicLearnerContext(directory: string) {
  const topicFile = path.resolve(directory, "..", "..", "topic.json");
  try {
    const topic = contentV2TopicSchema.parse(JSON.parse(await fs.readFile(topicFile, "utf8")));
    return {
      topicGrades: topic.grades,
      ...(topic.type === "kid-learning" ? { recommendedAgeRange: topic.recommendedAgeRange } : {}),
    };
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw cause;
  }
}

export async function hasCompleteV3DynamicQuestions(directory: string) {
  const files = await questionFiles(directory);
  if (!files.length) return false;
  for (const name of files) {
    const question = competitionQuestionV2Schema.parse(
      JSON.parse(await fs.readFile(path.join(directory, "questions", name), "utf8")),
    );
    if (needsPdfSourceReview(question)) return false;
    if (!question.dynamic?.compiledJs?.trim() || question.dynamicValidation?.status !== "passed") return false;
  }
  return true;
}

export async function generateV3DynamicQuestions(
  directory: string, codex: CliAiProvider, cancelled: () => boolean,
  update: (message: string, completed?: number, total?: number) => Promise<void>,
  activity?: (message: string) => void,
  blockedQuestionIds: ReadonlySet<string> = new Set(),
) {
  const quiz = contentV2QuizSchema.parse(await readV3QuizFields(directory));
  if (quiz.type !== "competition-paper") return 0;
  const learnerContext = await topicLearnerContext(directory);
  const questions = path.join(directory, "questions");
  const files = await questionFiles(directory);
  if (!files.length) throw new Error("The v3 quiz has no imported questions.");
  let failures = 0;
  const context = {
    contestId: quiz.topicId, quizId: quiz.id, title: quiz.title,
    year: quiz.year, grade: quiz.grade, round: quiz.round,
    ...learnerContext,
    supportedLanguages: quiz.supportedLanguages, quizDirectory: directory,
  };
  const loaded = await Promise.all(files.map(async name => {
    const file = path.join(questions, name);
    const raw = JSON.parse(await fs.readFile(file, "utf8"));
    const question = competitionQuestionV2Schema.parse(raw);
    const record = toRecord(question);
    // Picture choices always stay fixed. Other image questions go to the AI, which keeps them fixed unless the images are decorative.
    const images = questionHasImages(record);
    // A question that continues a shared context gets its text and images too.
    const sharedContext = await loadAiSharedContext(directory, question);
    const contextImageFiles = sharedContextImageReferences(sharedContext).flatMap(reference => {
      const file = imageAssetPath(reference);
      return file && file === path.basename(file) ? [path.join(directory, "assets", file)] : [];
    });
    return { file, raw, question, sharedContext, fixedImage: images && hasPictureChoices(record),
      imageFiles: [...new Set([...(images ? questionImageFiles(directory, record) : []), ...contextImageFiles])] };
  }));
  // Pack the questions that need AI together. Fixed and already-generated questions use local work only.
  const eligible = loaded.filter(({ question }) => !blockedQuestionIds.has(question.id) && !needsPdfSourceReview(question));
  const needsAi = (entry: (typeof loaded)[number]) => !entry.fixedImage && !entry.question.dynamic;
  const queue = [...eligible.filter(needsAi), ...eligible.filter(entry => !needsAi(entry))];
  for (let start = 0; start < queue.length; start += 5) {
    if (cancelled()) break;
    const batch = queue.slice(start, start + 5);
    const missing = batch.filter(needsAi);
    const proposals = new Map<string, unknown>();
    let batchError: unknown;
    if (missing.length) {
      const ids = missing.map(({ question }) => question.id);
      await update(`Generating dynamic code for batch ${ids.join(", ")}.`, start, files.length);
      try {
        const request = buildDynamicQuestionAiRequest({
          question: {}, context,
          instructions: (missing.some(entry => entry.imageFiles.length) ? imageQuestionInstructions + " " : "") + "Generate each supplied static question independently. At original parameters, reproduce the supplied Static question text, assets, ordered choices, correct answer, units, and full bilingual explanation exactly, including punctuation, Markdown and whitespace. Use each Static explanation as the template, not as a summary to rewrite. For random variants, substitute values and labels from the generated question while preserving the reasoning. Preserve each locale's exact number presentation: use QB.en/vi.number for written cardinal numbers, QB.en/vi.ordinal for ordinal words, and QB.en/vi.ordinal(value, true) for numeric ordinals such as 1st or thứ 1; keep digits when the static locale uses digits. " + shuffleInstructions + " Return each result with its matching questionId.",
        });
        const response = await codex.generate({
          ...request, promptCacheKey: "getgo-qb-v3-batch",
          payload: { ...request.payload, context: { ...context, questions: missing.map(entry => ({
            questionId: entry.question.id, ...sanitizeQuestionForAi(toRecord(entry.question), true),
            ...(entry.sharedContext ? { sharedContext: entry.sharedContext } : {}),
            ...(entry.imageFiles.length ? { imageFiles: entry.imageFiles.map(file => path.basename(file)) } : {}),
          })), ...(missing.some(entry => entry.imageFiles.length) ? { imagePaths: [...new Set(missing.flatMap(entry => entry.imageFiles))] } : {}) } },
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
          else proposals.set(row.questionId, row.proposal && typeof row.proposal === "object" ? repairProposalLatexEscapes(row.proposal) : row.proposal);
        }
      } catch (error) {
        batchError = error;
      }
    }
    for (const [offset, { file, raw, question, fixedImage, imageFiles }] of batch.entries()) {
    if (cancelled()) break;
    const index = start + offset;
    const id = question.id;
    let source = question.dynamic;
    try {
      if (question.dynamic?.compiledJs?.trim()) {
        await update(`Kept existing dynamic code for ${id}.`, index + 1, files.length);
        continue;
      }
      const record = toRecord(question);
      // An image question the AI could not handle falls back to the fixed Static template.
      const fallback = imageFiles.length > 0 && !question.dynamic && (batchError || !proposals.get(id));
      if (!fixedImage && !fallback && !question.dynamic && batchError) throw batchError;
      const proposal = question.dynamic ?? (fixedImage || fallback
        ? fixedImageSource(record)
        : validateDynamicQuestionProposal(proposals.get(id)));
      if (cancelled()) break;
      const { paramsGeneratorTs, questionGeneratorTs, originParamsTs, explanationGeneratorTs } = proposal;
      const code = {
        paramsGeneratorTs: fixedImage || fallback || paramsGeneratorTs.includes(codexQuestionGeneratorMarker) ? paramsGeneratorTs : `${codexQuestionGeneratorMarker}\n${paramsGeneratorTs}`,
        questionGeneratorTs, originParamsTs, explanationGeneratorTs,
      };
      source = code;
      const compiledJs = await compileDynamicQuestion({ ...record, advancedDynamic: code });
      if (cancelled()) break;
      const next = {
        ...raw, authoringMode: "advanced-dynamic",
        dynamic: { ...code, compiledJs, quizBuilderApiVersion: currentQuizBuilderApiVersion },
      };
      await writeQuestion(file, next);
      await update(fixedImage || fallback ? `Saved fixed Static template for ${id}.` : `Saved compiled dynamic code for ${id}.`, index + 1, files.length);
    } catch (error) {
      if (cancelled()) break;
      failures++;
      const message = errorMessage(error);
      await writeQuestion(file, { ...raw, ...unreviewedDynamic(question),
        ...(source ? { dynamic: source, authoringMode: "advanced-dynamic" } : {}),
        dynamicValidation: { status: "error", diagnostics: [`Generation: ${message}`] },
      });
      await update(`Review ${id}: dynamic generation failed. Static question retained. ${message}`, index + 1, files.length);
    }
    }
  }
  return failures;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function writeQuestion(file: string, question: unknown) {
  competitionQuestionV2Schema.parse(question);
  await fs.writeFile(file + ".tmp", JSON.stringify(question, null, 2) + "\n");
  await fs.rename(file + ".tmp", file);
}

export async function validateV3DynamicQuestions(
  directory: string, codex: CliAiProvider, validatePreview: DynamicPreviewValidator,
  cancelled: () => boolean,
  update: (message: string, completed: number, total: number) => Promise<void>,
  blockedQuestionIds: ReadonlySet<string> = new Set(),
) {
  const quiz = contentV2QuizSchema.parse(await readV3QuizFields(directory));
  if (quiz.type !== "competition-paper") return 0;
  const learnerContext = await topicLearnerContext(directory);
  const files = await questionFiles(directory);
  const service = new GetGoDynamicQuestionAiService(codex);
  let failures = 0;
  for (const [index, name] of files.entries()) {
    if (cancelled()) break;
    const file = path.join(directory, "questions", name);
    const raw = JSON.parse(await fs.readFile(file, "utf8"));
    const question = competitionQuestionV2Schema.parse(raw);
    const { id, dynamic } = question;
    if (needsPdfSourceReview(question)) {
      failures++;
      await update(`Reimport required [pdf-transcription-mismatch] for ${id}: ${question.feedback?.note}`, index + 1, files.length);
      continue;
    }
    if (blockedQuestionIds.has(id)) {
      failures++;
      await update(`Reimport required [static-review] for ${id}: Static content needs review.`, index + 1, files.length);
      continue;
    }
    if (!dynamic) {
      if (question.dynamicValidation?.status !== "error")
        await writeQuestion(file, { ...raw, ...unreviewedDynamic(question), dynamicValidation: { status: "error", diagnostics: ["No dynamic source is available to validate."] } });
      failures++;
      await update(`Review ${id}: no compiled dynamic code.`, index + 1, files.length);
      continue;
    }
    if (question.dynamicValidation?.status === "passed") {
      await update(`Kept validated dynamic code for ${id}.`, index + 1, files.length);
      continue;
    }
    const original = toRecord(question);
    const validate = (code: NonNullable<ContestQuizQuestionRecord["advancedDynamic"]>) =>
      validatePreview({ record: { ...original, advancedDynamic: code }, quizSharedCode: quiz.sharedCode, requireExactOrigin: true,
        // An image question that fails is replaced by a fixed template, which would lose its variation.
        requireMovingAnswer: !questionHasImages(original) });
    await update(`Testing ${id} with original and random parameters.`, index, files.length);
    let result = await validate(dynamic);
    if (result.status === "passed" && !dynamic.compiledJs) {
      try {
        dynamic.compiledJs = await compileDynamicQuestion({ ...original, advancedDynamic: dynamic });
        dynamic.quizBuilderApiVersion = currentQuizBuilderApiVersion;
      } catch (error) {
        result = { status: "error", diagnostics: [`Compilation: ${errorMessage(error)}`] };
      }
    }
    if (cancelled()) break;
    let candidate = dynamic;
    if (result.status === "error" && !questionHasImages(original)) {
      await update(`Repairing ${id} with AI: ${result.diagnostics.join(" ")}`, index, files.length);
      const initialDiagnostics = result.diagnostics;
      let repaired: typeof dynamic | undefined;
      try {
        const { paramsGeneratorTs, originParamsTs, questionGeneratorTs, explanationGeneratorTs } = dynamic;
        const fix = await service.fixProposal({
          originalQuestion: sanitizeQuestionForAi(original, true),
          currentCode: { paramsGeneratorTs, originParamsTs, questionGeneratorTs, explanationGeneratorTs },
          currentSummary: { parameterizedValues: [], explanation: "Generated during V3 migration.", assumptions: [], warnings: [], confidence: 0 },
          instructions: "Repair the listed validation failures. Reproduce the original Static question content, assets, answer, and complete bilingual explanations exactly at original parameters, including Markdown and whitespace. Use the full supplied Static explanations as the template. Parameterize only what varies, and keep the explanation consistent with generated answers. Ensure random bounds and dependent parameters are valid on every run. Preserve problem intent and assets; vary only the choice order when no other safe variation exists. " + shuffleInstructions,
          diagnostics: initialDiagnostics,
          context: {
            contestId: quiz.topicId, quizId: quiz.id, title: quiz.title,
            quizDirectory: directory, questionId: id,
            ...learnerContext,
            supportedLanguages: quiz.supportedLanguages,
          },
        });
        const code = { ...dynamic };
        for (const { field, source } of fix.changes) code[field] = repairLatexEscapes(source);
        if (!code.paramsGeneratorTs.includes(codexQuestionGeneratorMarker))
          code.paramsGeneratorTs = `${codexQuestionGeneratorMarker}\n${code.paramsGeneratorTs}`;
        repaired = { ...code, compiledJs: await compileDynamicQuestion({ ...original, advancedDynamic: code }),
          quizBuilderApiVersion: currentQuizBuilderApiVersion };
      } catch (error) {
        result = { status: "error", diagnostics: [...initialDiagnostics, `AI repair: ${errorMessage(error)}`] };
      }
      if (cancelled()) break;
      if (repaired) {
        await update(`Retesting ${id} after AI repair.`, index, files.length);
        const retest = await validate(repaired);
        if (retest.status === "passed") {
          result = retest;
          candidate = repaired;
        } else {
          result = { status: "error", diagnostics: [...initialDiagnostics, ...retest.diagnostics.map(message => `After AI repair: ${message}`)] };
        }
      }
    }
    if (result.status === "error" && questionHasImages(original) && candidate.paramsGeneratorTs.trim() !== fixedImageParams) {
      // An image question whose varied code fails keeps the exact Static content as a fixed template.
      const fixed = fixedImageSource(original);
      try {
        const compiled = { ...fixed, compiledJs: await compileDynamicQuestion({ ...original, advancedDynamic: fixed }),
          quizBuilderApiVersion: currentQuizBuilderApiVersion };
        const retest = await validate(compiled);
        if (retest.status === "passed") { result = retest; candidate = compiled; }
      } catch (error) {
        result = { status: "error", diagnostics: [...("diagnostics" in result ? result.diagnostics as string[] : []), `Fixed template: ${errorMessage(error)}`] };
      }
    }
    if (cancelled()) break;
    await writeQuestion(file, {
      ...raw, ...(result.status === "error" ? unreviewedDynamic(question) : {}),
      dynamic: candidate, dynamicValidation: result,
    });
    if (result.status === "error") failures++;
    await update(result.status === "passed" ? `Validated ${id}.`
      : `Review ${id}: validation failed. ${result.diagnostics.join(" ")}`, index + 1, files.length);
  }
  return failures;
}

function unreviewedDynamic(question: ReturnType<typeof competitionQuestionV2Schema.parse>) {
  return {
    status: question.status === "reviewed" ? "pending" : question.status,
    reviewStages: { static: question.reviewStages?.static ?? question.status === "reviewed", dynamic: false },
  };
}

function toRecord(question: ReturnType<typeof competitionQuestionV2Schema.parse>): ContestQuizQuestionRecord {
  return {
    question_no: Number(question.id.slice(1)), category: question.category,
    text_en: question.text.en, text_vn: question.text.vi, image_datas: question.assets,
    answer: question.answer, explanation: question.explanation, aiInstruction: question.aiInstruction,
  };
}
