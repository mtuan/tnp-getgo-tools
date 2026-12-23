import { promises as fs } from "node:fs";
import path from "node:path";
import { isContextQuestion } from "../../topics/domain/shared-context.js";
import { competitionQuestionV2Schema, type CompetitionQuestionV2, type ContentV2Quiz } from "../../topics/domain/content-v2.js";
import { groupedQuizQuestionsRoute } from "../../topics/repository/content-source.js";
import { contentQuizDirectory, contentTopicDirectory, contentTopicManifestPath, loadContentV2Quiz } from "../../topics/repository/content-v2-repository.js";
import type { CliAiProvider } from "./cli-ai-provider.js";
import { pdfImportCheckpoint } from "./pdf-import-checkpoints.js";
import type { trackPdfImport } from "./pdf-import-progress.js";
import { planReimport } from "./reimport-contexts.js";
import { reimportPdfQuiz } from "./pdf-quiz-reimport.js";
import { planQuizExamSplit, splitQuizByExam } from "../../topics/main/quiz-exam-split.js";

const exists = (file: string) => fs.access(file).then(() => true, () => false);

/**
 * Imports a saved V3 quiz again from its own source.pdf: fresh extraction, transcription, solving and translation.
 * Every question that is not Static-reviewed (and not in `skip`) is replaced by the new import, including its
 * Dynamic code. Reviewed questions stay byte-for-byte. The previous questions and source extraction are kept in
 * .repair-backups first.
 */
export async function reimportSavedPdfQuiz(
  root: string, topicId: string, quizId: string, jobId: string,
  codex: CliAiProvider, cancelled: () => boolean, progress: ReturnType<typeof trackPdfImport>, skip: ReadonlySet<string> = new Set(),
) {
  const directory = contentQuizDirectory(root, topicId, quizId);
  const savedPdf = path.join(directory, "source.pdf");
  if (!await exists(savedPdf)) throw new Error(`The quiz ${quizId} has no source.pdf to import again.`);
  const quiz = await loadContentV2Quiz(root, topicId, quizId);
  if (quiz.type !== "competition-paper") throw new Error("A competition paper is required.");
  const route = groupedQuizQuestionsRoute(root, contentTopicDirectory(root, topicId), quizId).replace(/tab=questions$/, "tab=static");
  // Nothing to replace when every saved question is reviewed or skipped: do not spend AI time on it.
  const savedNames = (await fs.readdir(path.join(directory, "questions")).catch(() => [])).filter(name => name.endsWith(".json"));
  const open = [];
  for (const name of savedNames) {
    const question = JSON.parse(await fs.readFile(path.join(directory, "questions", name), "utf8"));
    if (!(question.reviewStages?.static ?? question.status === "reviewed") && !skip.has(question.id)) open.push(question.id);
  }
  if (savedNames.length && !open.length) {
    await progress.reuse("extract", "Every question is already reviewed. Nothing was reimported.");
    return { route, directory, replaced: [] as string[], kept: savedNames.map(name => name.slice(0, -5)) };
  }
  const id = `${jobId}-full`.replace(/[^a-z0-9-]/gi, "-");
  const work = path.join(pdfImportCheckpoint(root, id).staging + "-result");
  // A copy without a sibling source-extract forces a fresh extraction of the PDF.
  const pdf = path.join(work, "source", "source.pdf");
  const fresh = path.join(work, "quiz", quizId);
  // A result prepared outside Tools (for example a tested import) is used when it came from the same PDF.
  const prepared = path.join(path.dirname(root), ".getgo-pdf-import-checkpoints", `prepared-${quizId}`, quizId);
  if (!await exists(fresh) && await exists(prepared)
    && (await fs.readFile(path.join(prepared, "source.pdf"))).equals(await fs.readFile(savedPdf))) {
    await fs.mkdir(path.dirname(fresh), { recursive: true });
    await fs.rename(prepared, fresh);
    await progress.reuse("extract", "Using the prepared import of this PDF.");
  }
  if (!await exists(fresh)) {
    await fs.mkdir(path.dirname(pdf), { recursive: true });
    await fs.mkdir(path.dirname(fresh), { recursive: true });
    await fs.copyFile(savedPdf, pdf);
    const bundle = await fs.readFile(path.join(directory, "source-bundle.json"), "utf8").then(JSON.parse).catch(() => null);
    await reimportPdfQuiz(root, contentTopicManifestPath(root, topicId), id, codex, cancelled, progress, fresh, {
      sourcePdfPath: pdf, topicId, resultDataset: "v3", quiz: { ...quiz, id: quizId, topicId } as ContentV2Quiz,
      ...(bundle?.originalFileName && Array.isArray(bundle.originalPages) ? { sourceBundle: {
        fileName: bundle.originalFileName, sha256: bundle.originalSha256, pages: bundle.originalPages, canonicalSource: bundle.canonicalSource,
      } } : {}),
    });
  }
  if (cancelled()) throw new Error("PDF import cancelled.");

  const backupParent = path.join(root, ".repair-backups");
  await fs.mkdir(backupParent, { recursive: true });
  const backup = await fs.mkdtemp(path.join(backupParent, `pdf-reimport-${quizId}-`));
  await fs.cp(path.join(directory, "questions"), path.join(backup, "questions"), { recursive: true });
  await progress.update(`Saved the previous questions to ${path.relative(root, backup)}.`);

  const questions = path.join(directory, "questions");
  const read = async (file: string) => JSON.parse(await fs.readFile(file, "utf8"));
  const newNames = (await fs.readdir(path.join(fresh, "questions"))).filter(name => name.endsWith(".json"));
  // The new import found several exams: a question it no longer has (an answer-key row read as a question, say)
  // has no exam to go to, so it is removed. The backup above keeps it.
  const mapPath = path.join(fresh, "source-extract", "question-map.json");
  const freshMap = await fs.readFile(mapPath, "utf8").then(JSON.parse).catch(() => null);
  const severalExams = new Set(Object.values(freshMap?.exams ?? {})).size > 1;
  const load = (folder: string, names: string[]) => Promise.all(names.map(name => read(path.join(folder, name))));
  // Read again: the import takes minutes, and the quiz may have been edited meanwhile.
  const savedNow = await load(questions, (await fs.readdir(questions)).filter(name => name.endsWith(".json"))) as CompetitionQuestionV2[];
  const contextNames = new Set(savedNow.filter(question => isContextQuestion(question as { kind?: unknown })).map(question => `${question.id}.json`));
  const plan = planReimport(savedNow, (await load(path.join(fresh, "questions"), newNames)).map(question => competitionQuestionV2Schema.parse(question)),
    question => Boolean(question.reviewStages?.static ?? question.status === "reviewed") || skip.has(question.id), severalExams);
  const { kept } = plan, replaced = [...plan.write.keys()];
  for (const [questionId, question] of plan.write)
    await fs.writeFile(path.join(questions, `${questionId}.json`), JSON.stringify(question, null, 2) + "\n");
  for (const contextId of plan.removed) await fs.rm(path.join(questions, `${contextId}.json`), { force: true });
  for (const note of plan.notes) await progress.update(note);
  if (plan.removed.length) await progress.update(`Removed contexts no question uses any more: ${plan.removed.join(", ")} (kept in the backup).`);
  if (Array.isArray(freshMap?.questions))
    await fs.writeFile(mapPath, JSON.stringify({ ...freshMap, questions: freshMap.questions.map((entry: { questionId: string }) =>
      ({ ...entry, questionId: plan.contextIds.get(entry.questionId) ?? entry.questionId })) }, null, 2) + "\n");
  // Contexts are merged above, so only questions can be left over.
  let leftover = (await fs.readdir(questions)).filter(name => name.endsWith(".json") && !newNames.includes(name) && !contextNames.has(name)
    && !plan.write.has(name.slice(0, -5)));
  if (severalExams && leftover.length) {
    for (const name of leftover) await fs.rm(path.join(questions, name), { force: true });
    await progress.update(`Removed ${leftover.length} questions the new import no longer finds (kept in the backup).`);
    leftover = [];
  }
  await fs.cp(path.join(fresh, "assets"), path.join(directory, "assets"), { recursive: true, force: true });
  // Reviewed questions may use repaired assets registered in the old extraction, so it is kept in the backup.
  if (await exists(path.join(directory, "source-extract")))
    await fs.rename(path.join(directory, "source-extract"), path.join(backup, "source-extract"));
  await fs.rename(path.join(fresh, "source-extract"), path.join(directory, "source-extract"));
  const oldRegistry = path.join(backup, "source-extract", "derived-assets.json");
  if (kept.length && await exists(oldRegistry) && !await exists(path.join(directory, "source-extract", "derived-assets.json")))
    await fs.copyFile(oldRegistry, path.join(directory, "source-extract", "derived-assets.json"));
  await fs.rm(work, { recursive: true, force: true });
  await progress.done(`Reimported ${replaced.length} questions and contexts from the PDF. Kept the content of ${kept.length} reviewed or skipped ones.`
    + (leftover.length ? ` Not in the new import, left as they were: ${leftover.map(name => name.slice(0, -5)).join(", ")}.` : ""));
  const examPlan = severalExams ? await planQuizExamSplit(root, path.join(directory, "manifest.json")) : undefined;
  if (examPlan && examPlan.exams.length < 2) await progress.update(`Not split into exams. ${examPlan.reason}`);
  if (examPlan && examPlan.exams.length > 1) {
    // One quiz per exam, in a folder that takes this quiz's place.
    const split = await splitQuizByExam(root, path.join(directory, "manifest.json"));
    await progress.update(`The PDF holds ${split.quizzes.length} exams; saved them as ${split.quizzes.length} quizzes in the folder "${split.folderTitle}".`);
    return { route: route.replace(`/quizzes/${quizId}`, `/quizzes/${split.folderId}/quizzes/${split.quizzes[0].quizId}`), directory, replaced, kept, split };
  }
  return { route, directory, replaced, kept };
}
