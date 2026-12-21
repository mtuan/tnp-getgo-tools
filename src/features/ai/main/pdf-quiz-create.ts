import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { contentQuizDirectory, contentTopicDirectory, contentTopicManifestPath } from "../../topics/repository/content-v2-repository.js";
import { withGroupedContentV3 } from "../../topics/repository/content-source.js";
import { parsePdfQuizCreateInput } from "../domain/pdf-quiz-create-input.js";
import type { CliAiProvider } from "./cli-ai-provider.js";
import type { trackPdfImport } from "./pdf-import-progress.js";
import { backfillSavedPdfQuiz } from "./pdf-quiz-backfill.js";
import { createPdfPageSubset } from "./pdf-page-subset.js";
import { planQuizExamSplit, splitQuizByExam } from "../../topics/main/quiz-exam-split.js";
import { detectQuizIconParts, dominantTheme, planQuizIcon } from "../../topics/domain/quiz-icon-detection.js";
import { parseTextContentIcon } from "../../../shared/domain/content-icon.js";

/**
 * The icon a new quiz gets, like the bulk icon update: the year from its title or ID (not the year field, which can
 * default to the import year), plus a country flag and region badge when the title names one, in the theme most
 * quizzes beside it use (else the topic's).
 */
async function newQuizIcon(quizzesDirectory: string, topicIcon: unknown, title: string, quizId: string) {
  const siblings = await fs.readdir(quizzesDirectory, { withFileTypes: true }).catch(() => []);
  const icons = await Promise.all(siblings.filter(entry => entry.isDirectory()).map(entry =>
    fs.readFile(path.join(quizzesDirectory, entry.name, "manifest.json"), "utf8")
      .then(text => (JSON.parse(text) as { fields?: { icon?: unknown } }).fields?.icon, () => undefined)));
  const plan = planQuizIcon(undefined, detectQuizIconParts(title, quizId), dominantTheme(icons) ?? parseTextContentIcon(topicIcon)?.theme);
  return plan.action === "set" ? plan.icon : undefined;
}

/**
 * A PDF with several exams restarts its numbering at question 1 for each exam, which the import saves as
 * `qN-duplicate-M`. Split such a fresh import into one quiz per exam, so the user never sees the mixed quiz.
 */
export async function splitImportedExams(root: string, destination: string, quizId: string, created: { route: string },
  progress: ReturnType<typeof trackPdfImport>) {
  const manifestPath = path.join(destination, "manifest.json");
  const plan = await planQuizExamSplit(root, manifestPath).catch(() => null);
  if (!plan?.exams.length) return created;
  try {
    const result = await splitQuizByExam(root, manifestPath);
    await progress.update(`The PDF holds ${result.quizzes.length} exams; saved them as ${result.quizzes.length} quizzes in the folder "${result.folderTitle}".`);
    return { ...created, split: result, route: created.route.replace(`/quizzes/${quizId}`, `/quizzes/${result.folderId}/quizzes/${result.quizzes[0].quizId}`) };
  } catch (error) {
    await progress.update(`Could not split the exams automatically; use Fix › Split into separate quizzes. ${error instanceof Error ? error.message : String(error)}`);
    return created;
  }
}

export async function createV3QuizFromPdf(
  root: string,
  topicId: string,
  rawInput: unknown,
  jobId: string,
  codex: CliAiProvider,
  cancelled: () => boolean,
  progress: ReturnType<typeof trackPdfImport>,
) {
  const input = parsePdfQuizCreateInput(rawInput);
  const pdf = await fs.readFile(input.sourcePdfPath);
  if (pdf.length < 5 || pdf.subarray(0, 5).toString("ascii") !== "%PDF-")
    throw new Error("The selected file is not a valid PDF.");
  const sourceSha256 = createHash("sha256").update(pdf).digest("hex");
  if (input.sourceBundleSha256 && sourceSha256 !== input.sourceBundleSha256)
    throw new Error("The selected bundle PDF changed. Select the PDF again.");
  const sectionSource = input.sourcePages?.length
    ? path.join(path.dirname(root), ".getgo-pdf-import-inputs", `${jobId}.pdf`) : input.sourcePdfPath;
  let saved = false;
  try {
    const result = await withGroupedContentV3(root, async () => {
      const topicDirectory = contentTopicDirectory(root, topicId);
      const topicDocument = JSON.parse(await fs.readFile(contentTopicManifestPath(root, topicId), "utf8"));
      const topic = (topicDocument.type === "topic" ? topicDocument.fields : topicDocument) as { grades?: unknown; icon?: unknown };
      const destination = contentQuizDirectory(root, topicId, input.quizId);
      const exists = await fs.access(destination).then(() => true, error => {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        return false;
      });
      if (exists) {
        const savedBundle = input.sourcePages?.length
          ? await fs.readFile(path.join(destination, "source-bundle.json"), "utf8").then(JSON.parse, error => {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
            return null;
          }) : null;
        if (input.sourcePages?.length && (savedBundle?.originalSha256 !== sourceSha256
          || JSON.stringify(savedBundle.originalPages) !== JSON.stringify(input.sourcePages)))
          throw new Error("The selected bundle and page selection do not match the saved quiz.");
        const source = savedBundle ? path.join(destination, "source.pdf") : input.sourcePdfPath;
        return backfillSavedPdfQuiz(root, topicId, input.quizId, source, codex, cancelled, progress);
      }
      if (input.sourcePages?.length) await createPdfPageSubset(input.sourcePdfPath, sectionSource, input.sourcePages);
      const order = [...(await fs.readdir(topicDirectory, { withFileTypes: true }))]
        .filter(entry => entry.isDirectory()).length;
      const icon = await newQuizIcon(path.dirname(destination), topic.icon, input.title, input.quizId);
      const { reimportPdfQuiz } = await import("./pdf-quiz-reimport.js");
      const created = await reimportPdfQuiz(root, contentTopicManifestPath(root, topicId), jobId, codex, cancelled, progress, destination, {
        sourcePdfPath: sectionSource,
        topicId,
        resultDataset: "v3",
        ...(input.sourcePages?.length ? { sourceBundle: {
          fileName: path.basename(input.sourcePdfPath), sha256: sourceSha256,
          pages: input.sourcePages,
          ...(!path.relative(root, input.sourcePdfPath).startsWith("..")
            ? { canonicalSource: path.relative(root, input.sourcePdfPath).split(path.sep).join("/") } : {}),
        } } : {}),
        quiz: {
          schemaVersion: 2,
          id: input.quizId,
          topicId,
          type: "competition-paper",
          title: input.title,
          description: input.description,
          sharedCode: "",
          grade: input.grade || (Array.isArray(topic.grades) && topic.grades.length ? topic.grades.join("–") : "unspecified"),
          round: input.round,
          year: input.year,
          ...(icon ? { icon } : {}),
          supportedLanguages: input.supportedLanguages,
          status: "draft",
          order,
        },
      });
      return splitImportedExams(root, destination, input.quizId, created, progress);
    });
    saved = true;
    return result;
  } finally {
    if (saved && sectionSource !== input.sourcePdfPath) await fs.rm(sectionSource, { force: true });
  }
}
