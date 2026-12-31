import { promises as fs } from "node:fs";
import path from "node:path";
import {
  examHeadingNumber, groupQuestionsByExam, splitQuestionNumber, type QuizExamHeading,
  type QuizExamSplitPlan, type QuizExamSplitQuestion, type QuizExamSplitResult,
} from "../domain/quiz-exam-split.js";
import { subsetQuizSource } from "./quiz-source-subset.js";
import { isContextQuestion, orderBefore } from "../domain/shared-context.js";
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
  const contexts: Array<{ file: string; document: Json; pages: number[] }> = [];
  const unsupported: string[] = [];
  for (const file of files) {
    const id = file.replace(/\.json$/, "");
    const number = file.endsWith(".json") ? splitQuestionNumber(id) : undefined;
    const document = file.endsWith(".json") ? await readJson(path.join(questionsDirectory, file)) : {};
    const pages = Array.isArray(document.sourceContent?.pages) ? document.sourceContent.pages.filter(Number.isInteger) as number[] : [];
    if (isContextQuestion(document as { kind?: unknown })) { contexts.push({ file, document, pages }); continue; }
    if (number === undefined) { unsupported.push(file); continue; }
    const page = pages.length ? Math.min(...pages) : undefined;
    const tops = (Array.isArray(document.sourceContent?.elements) ? document.sourceContent.elements : [])
      .filter((element: Json) => element?.page === page && Array.isArray(element.bbox) && Number.isFinite(element.bbox[1]))
      .map((element: Json) => Number(element.bbox[1]));
    questions.push({ id, number, page, top: tops.length ? Math.min(...tops) : undefined,
      category: typeof document.category === "string" ? document.category : undefined,
      order: Number.isFinite(document.order) ? Number(document.order) : number, file, document });
  }
  // The PDF import records which exam each question belongs to when the PDF collects several.
  const questionMap = await readJson(path.join(directory, "source-extract", "question-map.json")).catch(() => null);
  const exams = questionMap?.exams && typeof questionMap.exams === "object" ? questionMap.exams as Record<string, unknown> : {};
  for (const question of questions) if (Number.isInteger(exams[question.id])) question.exam = Number(exams[question.id]);
  // Numbered exam headings ("ĐỀ SỐ 1") in the source extraction mark where each exam starts.
  const headings: Array<QuizExamHeading> = [];
  const extraction = await readJson(path.join(directory, "source-extract", "document.json")).catch(() => null);
  for (const sourcePage of Array.isArray(extraction?.pages) ? extraction.pages as Json[] : [])
    for (const element of Array.isArray(sourcePage.elements) ? sourcePage.elements as Json[] : []) {
      if (element.type !== "text" || typeof element.text !== "string" || !Array.isArray(element.bbox)) continue;
      const number = examHeadingNumber(element.text);
      if (number !== undefined) headings.push({ number, page: Number(sourcePage.number), top: Number(element.bbox[1]) });
    }
  contexts.sort((left, right) => Number(left.document.order) - Number(right.document.order));
  return { directory, manifest, fields, questions, contexts, unsupported, headings };
}

export async function planQuizExamSplit(root: string, manifestPathValue: unknown): Promise<QuizExamSplitPlan & { loaded: Awaited<ReturnType<typeof loadQuiz>>; groups: LoadedQuestion[][] }> {
  const manifestPath = resolveQuizManifest(root, manifestPathValue);
  const loaded = await loadQuiz(manifestPath);
  const quizId = String(loaded.fields.id ?? path.basename(loaded.directory));
  const title = String(loaded.fields.title ?? quizId);
  const empty = (reason: string) => ({ quizId, title, exams: [], reason, loaded, groups: [] });
  if (loaded.fields.type !== "competition-paper") return empty("Only competition papers can be split into exams.");
  if (!loaded.questions.some(question => question.id.includes("-duplicate-"))
    && new Set(loaded.questions.flatMap(question => question.exam ? [question.exam] : [])).size < 2)
    return empty("No question number repeats, so this quiz holds a single exam.");
  if (loaded.unsupported.length)
    return empty(`Split by hand: the quiz has other question files (${loaded.unsupported.slice(0, 3).join(", ")}).`);
  const unused = loaded.contexts.find(context => !loaded.questions.some(question => question.document.contextRef === context.document.id));
  if (unused) return empty(`Split by hand: no question uses the context ${unused.document.id}, so its exam is unknown.`);
  const publishState = await readJson(path.join(loaded.directory, "publish-state.json")).catch(() => null);
  if (publishState?.targets && Object.keys(publishState.targets).length)
    return empty("This quiz is already published; split it by hand so published links are not lost.");
  const groups = groupQuestionsByExam(loaded.questions, loaded.headings) as LoadedQuestion[][];
  if (groups.length < 2) return empty("The question numbers do not restart, so no exam boundaries were found.");
  // An exam that repeats a question number within one section means the boundaries were not found: do not
  // cut the PDF on a guess.
  const crowded = groups.findIndex(group => {
    const seen = group.map(question => `${question.category?.trim() ?? ""}\u0000${question.number}`);
    return new Set(seen).size < seen.length;
  });
  if (crowded >= 0)
    return empty(`Split by hand: exam ${crowded + 1} of ${groups.length} repeats question numbers, so the exam boundaries are uncertain.`);
  const exams = groups.map((group, index) => ({
    index: index + 1,
    quizId: `${quizId}-de-${index + 1}`,
    // The collection's folder carries its name, so each quiz is just its exam.
    title: `Đề ${index + 1}`,
    pages: [...new Set([
      ...group.flatMap(question => question.page === undefined ? [] : [question.page]),
      ...contextsOf(loaded, group).flatMap(context => context.pages),
    ])].sort((a, b) => a - b),
    questionIds: group.map(question => question.id),
  }));
  return { quizId, title, exams, loaded, groups };
}

/** The contexts an exam's questions use, in order. One used by two exams goes to both. */
const contextsOf = (loaded: Awaited<ReturnType<typeof loadQuiz>>, group: readonly LoadedQuestion[]) =>
  loaded.contexts.filter(context => group.some(question => question.document.contextRef === context.document.id));

/** A context's place in its exam: before the question it was printed before, and before every question that uses it. */
function contextOrder(context: Json, group: readonly LoadedQuestion[], taken: Set<number>) {
  const next = group.map((question, index) => ({ index, order: question.order })).filter(item => item.order > Number(context.order))
    .sort((left, right) => left.order - right.order)[0]?.index ?? Infinity;
  const order = orderBefore(Math.min(next, group.findIndex(question => question.document.contextRef === context.id)), taken);
  taken.add(order);
  return order;
}

/** Text of the import's duplicate-number warning, which no longer applies once each exam has its own quiz. */
const duplicateNote = /\s*Duplicate source number \d+; saved as q\d+-duplicate-\d+\.\s*/g;

function renameQuestion(document: Json, id: string, order: number): Json {
  const next: Json = { ...document, id, order };
  if (next.feedback && typeof next.feedback === "object" && typeof next.feedback.note === "string") {
    const note = next.feedback.note.replace(duplicateNote, " ").trim();
    const duplicate = note !== next.feedback.note.trim();
    next.feedback = { ...next.feedback, note };
    // The warning also marked the question as wrong; the notes after it have their own marks.
    const others = note.replace(/an English or Vietnamese explanation is empty\./, "").replace(/Check the answer:[\s\S]*$/, "").trim();
    if (duplicate && !others && Array.isArray(next.feedback.issues))
      next.feedback.issues = next.feedback.issues.filter((issue: unknown) => issue !== "wrong-question");
    if (!note && !(Array.isArray(next.feedback.issues) && next.feedback.issues.length)) delete next.feedback;
  }
  return next;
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
  // The folder takes the quiz's place, beside the topic's single quizzes. It is built under a temporary name
  // and renamed once the quiz is gone, since the two share their name.
  const destination = path.join(path.dirname(loaded.directory), folderId);
  const parent = `${destination}.splitting`;
  await fs.rm(parent, { recursive: true, force: true });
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
      const taken = new Set<number>();
      for (const { file, document } of contextsOf(loaded, group)) {
        renamed.set(document.id, document.id);
        const context = { ...document, order: contextOrder(document, group, taken) };
        await writeJson(path.join(directory, "questions", file), context);
        const text = JSON.stringify(context);
        for (const asset of assetFiles) if (text.includes(asset)) used.add(asset);
      }
      if (used.size) await fs.mkdir(path.join(directory, "assets"), { recursive: true });
      for (const asset of used)
        await fs.cp(path.join(loaded.directory, "assets", asset), path.join(directory, "assets", asset), { recursive: true });
      if (questionMap && Array.isArray(questionMap.questions))
        // Each new quiz holds one exam, so the exam assignments are not carried over.
        await writeJson(path.join(directory, "source-extract", "question-map.json"), {
          ...Object.fromEntries(Object.entries(questionMap).filter(([key]) => key !== "exams")),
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
  await fs.rename(parent, destination);
  for (const quiz of quizzes) quiz.manifestPath = path.join(destination, path.relative(parent, quiz.manifestPath));
  return { folderId, folderTitle: plan.title, quizzes };
}
