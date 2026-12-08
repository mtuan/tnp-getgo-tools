import { promises as fs } from "node:fs";
import path from "node:path";
import { contentQuizDirectory, contentTopicDirectory, contentTopicManifestPath } from "../../topics/repository/content-v2-repository.js";
import { withGroupedContentV3 } from "../../topics/repository/content-source.js";
import { parsePdfQuizCreateInput } from "../domain/pdf-quiz-create-input.js";
import type { CodexCliAiProvider } from "./codex-cli-ai.js";
import type { trackPdfImport } from "./pdf-import-progress.js";
import { reimportPdfQuiz } from "./pdf-quiz-reimport.js";
import { createPdfPageSubset } from "./pdf-page-subset.js";

export async function createV3QuizFromPdf(
  root: string,
  topicId: string,
  rawInput: unknown,
  jobId: string,
  codex: CodexCliAiProvider,
  cancelled: () => boolean,
  progress: ReturnType<typeof trackPdfImport>,
) {
  const input = parsePdfQuizCreateInput(rawInput);
  const pdf = await fs.readFile(input.sourcePdfPath);
  if (pdf.length < 5 || pdf.subarray(0, 5).toString("ascii") !== "%PDF-")
    throw new Error("The selected file is not a valid PDF.");
  const sectionSource = input.sourcePages?.length
    ? path.join(path.dirname(root), ".getgo-pdf-import-inputs", `${jobId}.pdf`) : input.sourcePdfPath;
  let saved = false;
  try {
    if (input.sourcePages?.length) await createPdfPageSubset(input.sourcePdfPath, sectionSource, input.sourcePages);
    const result = await withGroupedContentV3(root, async () => {
    const topicDirectory = contentTopicDirectory(root, topicId);
    const topicDocument = JSON.parse(await fs.readFile(contentTopicManifestPath(root, topicId), "utf8"));
    const topic = (topicDocument.type === "topic" ? topicDocument.fields : topicDocument) as { grades?: unknown };
    const destination = contentQuizDirectory(root, topicId, input.quizId);
    await fs.access(destination).then(
      () => { throw new Error(`Quiz ${input.quizId} already exists.`); },
      error => { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; },
    );
    const order = [...(await fs.readdir(topicDirectory, { withFileTypes: true }))]
      .filter(entry => entry.isDirectory()).length;
    return reimportPdfQuiz(root, contentTopicManifestPath(root, topicId), jobId, codex, cancelled, progress, destination, {
      sourcePdfPath: sectionSource,
      topicId,
      resultDataset: "v3",
      ...(input.sourcePages?.length ? { sourceBundle: {
        fileName: path.basename(input.sourcePdfPath), sha256: input.sourceBundleSha256,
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
        supportedLanguages: input.supportedLanguages,
        status: "draft",
        order,
      },
    });
    });
    saved = true;
    return result;
  } finally {
    if (saved && sectionSource !== input.sourcePdfPath) await fs.rm(sectionSource, { force: true });
  }
}
