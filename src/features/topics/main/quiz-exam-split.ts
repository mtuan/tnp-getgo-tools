import { promises as fs } from "node:fs";
import path from "node:path";
import {
  examHeadingNumber, groupQuestionsByExam, splitQuestionNumber, type QuizExamHeading,
  type QuizExamSplitPlan, type QuizExamSplitQuestion, type QuizExamSplitResult,
} from "../domain/quiz-exam-split.js";
import { subsetQuizSource } from "./quiz-source-subset.js";
import { contentV2TopicSchema } from "../domain/content-v2.js";
import { folderManifest } from "../domain/content-v3-folder-manifest.js";

type Json = Record<string, any>;
const readJson = async (file: string) => JSON.parse(await fs.readFile(file, "utf8")) as Json;
const writeJson = (file: string, value: unknown) => fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
const exists = (file: string) => fs.access(file).then(() => true, () => false);

function resolveQuizManifest(root: string, manifestPath: unknown): string {
  if (typeof manifestPath !== "string" || !path.isAbsolute(manifestPath) || path.basename(manifestPath) !== "manifest.json")
    throw new Error("Invalid V3 quiz path.");
  const relative = path.relative(path.resolve(root, "content-v3"), manifestPath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Quiz is outside the selected V3 repository.");
  return manifestPath;
}

interface LoadedQuestion extends QuizExamSplitQuestion { file: string; document: Json }

async function loadQuiz(manifestPath: string) {
  const directory = path.dirname(manifestPath);
  const manifest = await readJson(manifestPath);
  const fields = (manifest.type === "quiz" ? manifest.fields : manifest) as Json;
  const questionsDirectory = path.join(directory, "questions");
  const files = (await fs.readdir(questionsDirectory).catch(() => [] as string[])).filter(file => !file.startsWith("."));
  const questions: LoadedQuestion[] = [];
  const unsupported: string[] = [];
  for (const file of files) {
    const id = file.replace(/\.json$/, "");
    const number = file.endsWith(".json") ? splitQuestionNumber(id) : undefined;
    if (number === undefined) { unsupported.push(file); continue; }
    const document = await readJson(path.join(questionsDirectory, file));
    const pages = Array.isArray(document.sourceContent?.pages) ? document.sourceContent.pages.filter(Number.isInteger) as number[] : [];
    const page = pages.length ? Math.min(...pages) : undefined;
    const tops = (Array.isArray(document.sourceContent?.elements) ? document.sourceContent.elements : [])
      .filter((element: Json) => element?.page === page && Array.isArray(element.bbox) && Number.isFinite(element.bbox[1]))
      .map((element: Json) => Number(element.bbox[1]));
    questions.push({ id, number, page, top: tops.length ? Math.min(...tops) : undefined,
      category: typeof document.category === "string" ? document.category : undefined,
      order: Number.isFinite(document.order) ? Number(document.order) : number, file, document });
  }
  // Numbered exam headings ("ĐỀ SỐ 1") in the source extraction mark where each exam starts.
  const headings: Array<QuizExamHeading> = [];
  const extraction = await readJson(path.join(directory, "source-extract", "document.json")).catch(() => null);
  for (const sourcePage of Array.isArray(extraction?.pages) ? extraction.pages as Json[] : [])
    for (const element of Array.isArray(sourcePage.elements) ? sourcePage.elements as Json[] : []) {
      if (element.type !== "text" || typeof element.text !== "string" || !Array.isArray(element.bbox)) continue;
      const number = examHeadingNumber(element.text);
      if (number !== undefined) headings.push({ number, page: Number(sourcePage.number), top: Number(element.bbox[1]) });
    }
  return { directory, manifest, fields, questions, unsupported, headings };
}

export async function planQuizExamSplit(root: string, manifestPathValue: unknown): Promise<QuizExamSplitPlan & { loaded: Awaited<ReturnType<typeof loadQuiz>>; groups: LoadedQuestion[][] }> {
  const manifestPath = resolveQuizManifest(root, manifestPathValue);
  const loaded = await loadQuiz(manifestPath);
  const quizId = String(loaded.fields.id ?? path.basename(loaded.directory));
  const title = String(loaded.fields.title ?? quizId);
  const empty = (reason: string) => ({ quizId, title, exams: [], reason, loaded, groups: [] });
  if (loaded.fields.type !== "competition-paper") return empty("Only competition papers can be split into exams.");
  if (!loaded.questions.some(question => question.id.includes("-duplicate-")))
    return empty("No question number repeats, so this quiz holds a single exam.");
  if (loaded.unsupported.length)
    return empty(`Split by hand: the quiz has other question files (${loaded.unsupported.slice(0, 3).join(", ")}).`);
  if (loaded.questions.some(question => question.document.contextRefs || question.document.kind === "context"))
    return empty("Split by hand: some questions use shared contexts.");
  const publishState = await readJson(path.join(loaded.directory, "publish-state.json")).catch(() => null);
  if (publishState?.targets && Object.keys(publishState.targets).length)
    return empty("This quiz is already published; split it by hand so published links are not lost.");
  const groups = groupQuestionsByExam(loaded.questions, loaded.headings) as LoadedQuestion[][];
  if (groups.length < 2) return empty("The question numbers do not restart, so no exam boundaries were found.");
  const exams = groups.map((group, index) => ({
    index: index + 1,
    quizId: `${quizId}-de-${index + 1}`,
    // The collection's folder carries its name, so each quiz is just its exam.
    title: `Đề ${index + 1}`,
    pages: [...new Set(group.flatMap(question => question.page === undefined ? [] : [question.page]))].sort((a, b) => a - b),
    questionIds: group.map(question => question.id),
  }));
  return { quizId, title, exams, loaded, groups };
}

/** Text of the import's duplicate-number warning, which no longer applies once each exam has its own quiz. */
const duplicateNote = /\s*Duplicate source number \d+; saved as q\d+-duplicate-\d+\.\s*/g;

function renameQuestion(document: Json, id: string, order: number): Json {
  const next: Json = { ...document, id, order };
  if (next.feedback && typeof next.feedback === "object" && typeof next.feedback.note === "string") {
    const note = next.feedback.note.replace(duplicateNote, " ").trim();
    next.feedback = { ...next.feedback, note };
    if (!note && !(Array.isArray(next.feedback.issues) && next.feedback.issues.length)) delete next.feedback;
  }
  return next;
}

/** The topic folder that holds a quiz: its parent, or the parent of a legacy `quizzes/` container. */
function owningTopicDirectory(quizDirectory: string) {
  const parent = path.dirname(quizDirectory);
  return path.basename(parent) === "quizzes" ? path.dirname(parent) : parent;
}

/**
 * Splits a multi-exam quiz into a new folder (named after the collection) holding one quiz per exam,
 * then removes the original quiz folder.
 */
export async function splitQuizByExam(root: string, manifestPathValue: unknown): Promise<QuizExamSplitResult> {
  const plan = await planQuizExamSplit(root, manifestPathValue);
  if (!plan.exams.length) throw new Error(plan.reason ?? "This quiz cannot be split.");
  const { loaded, groups } = plan;
  const folderId = plan.quizId;
  const parent = path.join(owningTopicDirectory(loaded.directory), folderId);
  if (await exists(parent)) throw new Error(`Folder ${folderId} already exists.`);
  const assetFiles = await fs.readdir(path.join(loaded.directory, "assets")).catch(() => [] as string[]);
  const questionMap = await readJson(path.join(loaded.directory, "source-extract", "question-map.json")).catch(() => null);
  const quizzes: QuizExamSplitResult["quizzes"] = [];
  try {
    await fs.mkdir(parent);
    const grade = String(loaded.fields.grade ?? "").match(/\d+/g)?.map(Number) ?? [];
    const topic = contentV2TopicSchema.parse({
      schemaVersion: 2, id: folderId, type: "competition", title: { en: plan.title, vi: plan.title },
      description: "", subjects: [], grades: grade, supportedLanguages: loaded.fields.supportedLanguages ?? ["en", "vi"],
      status: "draft", order: Number.isFinite(loaded.fields.order) ? Number(loaded.fields.order) : 0,
      subject: "mathematics", rounds: [], gradeGroups: [],
    });
    await writeJson(path.join(parent, "manifest.json"), folderManifest("topic", topic));
    for (const [position, exam] of plan.exams.entries()) {
      const group = groups[position];
      const directory = path.join(parent, exam.quizId);
      await fs.mkdir(path.join(directory, "questions"), { recursive: true });
      const fields = { ...loaded.fields, id: exam.quizId, topicId: folderId, title: exam.title, order: position };
      await writeJson(path.join(directory, "manifest.json"),
        loaded.manifest.type === "quiz" ? { ...loaded.manifest, fields } : fields);
      for (const file of ["source.pdf", "source-bundle.json"])
        if (await exists(path.join(loaded.directory, file))) await fs.copyFile(path.join(loaded.directory, file), path.join(directory, file));
      if (await exists(path.join(loaded.directory, "source-extract")))
        await fs.cp(path.join(loaded.directory, "source-extract"), path.join(directory, "source-extract"), { recursive: true });
      const renamed = new Map<string, string>();
      const used = new Set<string>();
      for (const [order, question] of group.entries()) {
        // Numbered in exam order: sections inside one exam may each restart at 1.
        const id = `q${order + 1}`;
        renamed.set(question.id, id);
        const document = renameQuestion(question.document, id, order);
        await writeJson(path.join(directory, "questions", `${id}.json`), document);
        const text = JSON.stringify(document);
        for (const asset of assetFiles) if (text.includes(asset)) used.add(asset);
      }
      if (used.size) await fs.mkdir(path.join(directory, "assets"), { recursive: true });
      for (const asset of used)
        await fs.cp(path.join(loaded.directory, "assets", asset), path.join(directory, "assets", asset), { recursive: true });
      if (questionMap && Array.isArray(questionMap.questions))
        await writeJson(path.join(directory, "source-extract", "question-map.json"), {
          ...questionMap,
          questions: questionMap.questions.flatMap((entry: Json) => renamed.has(entry.questionId)
            ? [{ ...entry, questionId: renamed.get(entry.questionId) }] : []),
        });
      // Each quiz keeps only its exam's PDF pages, renumbered from 1.
      await subsetQuizSource(directory, exam.pages);
      quizzes.push({ quizId: exam.quizId, title: exam.title, questionCount: group.length, manifestPath: path.join(directory, "manifest.json") });
    }
  } catch (error) {
    await fs.rm(parent, { recursive: true, force: true });
    throw error;
  }
  // The content repository is in git, so the original quiz stays recoverable from history.
  await fs.rm(loaded.directory, { recursive: true, force: true });
  return { folderId, folderTitle: plan.title, quizzes };
}
