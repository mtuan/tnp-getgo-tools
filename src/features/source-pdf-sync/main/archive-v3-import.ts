import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { DeploymentJobReportStep, DynamicQuestionAiJob } from "../../../shared/domain/models.js";
import type { ContentV2Quiz } from "../../topics/domain/content-v2.js";
import { archivedQuizRouteParts, groupedContentV3Folders, groupedQuizQuestionsRoute, withGroupedContentV3 } from "../../topics/repository/content-source.js";
import { contentTopicManifestPath } from "../../topics/repository/content-v2-repository.js";
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js";
import type { CliAiProvider } from "../../ai/main/cli-ai-provider.js";
import type { DynamicPreviewValidator } from "../../ai/main/dynamic-preview-validation.js";
import { pdfImportSteps } from "../../ai/main/pdf-import-progress.js";
import { reimportPdfQuiz } from "../../ai/main/pdf-quiz-reimport.js";
import { generateV3DynamicQuestions, hasCompleteV3DynamicQuestions, validateV3DynamicQuestions } from "../../ai/main/content-v3-dynamic.js";
import {
  kangarooLevels, planArchiveImport, type ArchivePaper, type ExistingV3Quiz, type KangarooLevel, type SourcePdfSite,
} from "../domain/source-pdf-sync.js";
import { normalizeSourceRelativePath, paperInFolders } from "../domain/source-pdf-browser.js";

const sha256 = async (file: string) => createHash("sha256").update(await fs.readFile(file)).digest("hex");
const exists = (file: string) => fs.access(file).then(() => true, () => false);
/** Papers imported at the same time, each with its own AI provider. */
const archiveImportConcurrency = 3;

interface IndexEntry { year: number; level: string; site: string; file: string }

async function readArchive(root: string): Promise<Array<Omit<ArchivePaper, "sha256"> & { absolute: string }>> {
  const indexPath = path.join(root, "sources", "ikmc", "index.json");
  const raw = JSON.parse(await fs.readFile(indexPath, "utf8").catch(() => {
    throw new Error("sources/ikmc/index.json was not found. Run Sync missing source PDFs first.");
  }));
  const entries: IndexEntry[] = Array.isArray(raw) ? raw : raw?.files ?? [];
  const papers: Array<Omit<ArchivePaper, "sha256"> & { absolute: string }> = [];
  for (const entry of entries) {
    if (!(kangarooLevels as readonly string[]).includes(entry.level) || !Number.isInteger(Number(entry.year))) continue;
    const site: SourcePdfSite | null = /matematica/.test(entry.site) ? "matematica-pt" : /pakistan/.test(entry.site) ? "kangaroo-pakistan" : null;
    if (!site || typeof entry.file !== "string") continue;
    for (const candidate of [entry.file, path.join("sources", "ikmc", entry.file)]) {
      if (path.isAbsolute(candidate) || candidate.split(/[\\/]/).includes("..")) continue;
      const absolute = path.join(root, candidate);
      if (await exists(absolute)) {
        papers.push({ year: Number(entry.year), level: entry.level as KangarooLevel, site, file: candidate.split(path.sep).join("/"), absolute });
        break;
      }
    }
  }
  return papers.sort((a, b) => a.level.localeCompare(b.level) || a.year - b.year || a.site.localeCompare(b.site));
}

/** Existing IKMC V3 quizzes with their title, year and the hash of their source PDF. */
async function existingV3Quizzes(root: string): Promise<{ quizzes: ExistingV3Quiz[]; topics: Map<string, string> }> {
  return withGroupedContentV3(root, async () => {
    const index = groupedContentV3Folders();
    const topics = new Map([...(index?.topics ?? new Map())].filter(([id]) => id.startsWith("ikmc-main-")).map(([id, node]) => [id, node.directory]));
    const quizzes: ExistingV3Quiz[] = [];
    for (const node of index?.quizzes.values() ?? []) {
      if (!node.parentTopicId?.startsWith("ikmc-main-")) continue;
      const fields = node.fields as { title?: unknown; year?: unknown };
      const pdf = path.join(node.directory, "source.pdf");
      const bundle = JSON.parse(await fs.readFile(path.join(node.directory, "source-bundle.json"), "utf8").catch(() => "null"));
      const canonical = typeof bundle?.canonicalSource === "string" ? path.join(root, bundle.canonicalSource) : null;
      const hashed = canonical && await exists(canonical) ? canonical : await exists(pdf) ? pdf : null;
      quizzes.push({
        topicId: node.parentTopicId, quizId: node.id, title: String(fields.title ?? node.id), year: Number(fields.year),
        sourceSha256: hashed ? await sha256(hashed) : undefined,
      });
    }
    return { quizzes, topics };
  });
}

/** Creates content-v3/IKMC/<topicId> from the content-v2 topic metadata, or from a sibling IKMC topic. */
async function ensureTopic(root: string, topicId: string, topics: Map<string, string>, level: KangarooLevel): Promise<string> {
  const known = topics.get(topicId);
  if (known) return known;
  const destination = path.join(root, "content-v3", "IKMC", topicId);
  const v2 = path.join(root, "content-v2", "topics", topicId, "topic.json");
  let topic: Record<string, unknown>;
  if (await exists(v2)) topic = JSON.parse(await fs.readFile(v2, "utf8"));
  else {
    const sibling = [...topics.values()][0];
    if (!sibling) throw new Error(`No IKMC topic exists to copy for ${topicId}.`);
    topic = JSON.parse(await fs.readFile(path.join(sibling, "topic.json"), "utf8"));
    topic = { ...topic, id: topicId, title: `Kangaroo ${level.replace("-", " ")}`, order: kangarooLevels.indexOf(level) };
  }
  await fs.mkdir(path.join(destination, "quizzes"), { recursive: true });
  await fs.writeFile(path.join(destination, "topic.json"), `${JSON.stringify(topic, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  topics.set(topicId, destination);
  return destination;
}

/**
 * Imports every paper in sources/ikmc that is not yet a V3 quiz. Each paper is one task. Completed tasks stay
 * completed across pause, resume, retry and restart; a paused or interrupted task starts again.
 */
export async function importArchiveToV3(
  root: string, job: DynamicQuestionAiJob, createCodex: () => CliAiProvider,
  validatePreview: DynamicPreviewValidator, persist: () => Promise<void>,
) {
  const running = () => job.status === "running";
  job.logs ??= [];
  const log = (message: string, stream: "system" | "stderr" = "system") =>
    job.logs!.push({ timestamp: new Date().toISOString(), stream, message });
  const previous = new Map((job.steps ?? []).map((task) => [task.id, task]));
  log("Reading sources/ikmc and existing V3 quizzes.");
  await persist();

  // Only papers in the folders chosen for this job; jobs started before folders could be chosen take every paper.
  const includeFolders = Array.isArray(job.input.context.includeFolders)
    ? job.input.context.includeFolders.map(normalizeSourceRelativePath) : undefined;
  const archive = (await readArchive(root)).filter((paper) => paperInFolders(paper.file, includeFolders));
  if (!archive.length) throw new Error(`No archive papers are in ${includeFolders?.map((folder) => `sources/${folder}`).join(", ") ?? "sources/ikmc"}.`);
  const { quizzes: existing, topics } = await existingV3Quizzes(root);
  const takenIds = new Set(existing.map((quiz) => `${quiz.topicId}/${quiz.quizId}`));
  const entries: Array<{ paper: ArchivePaper; absolute: string; topicId: string; quizId: string; title: string; task: DeploymentJobReportStep; staticDone?: boolean }> = [];
  const steps: DeploymentJobReportStep[] = [];
  // Papers already in V3 or ambiguous never become tasks: the list holds only papers to import and ones this job finished.
  let skipped = 0;
  let finishedEarlier = 0;
  for (const item of archive) {
    if (!running()) return;
    const id = item.file;
    const earlier = previous.get(id);
    if (earlier?.status === "completed") { steps.push(earlier); finishedEarlier += 1; continue; }
    const paper: ArchivePaper = { ...item, sha256: await sha256(item.absolute) };
    // A paper stopped after its static import: finish its dynamic questions instead of skipping it as a duplicate.
    const started = archivedQuizRouteParts(earlier?.resultRoute);
    const startedQuiz = started && existing.find((quiz) => quiz.topicId === started.topicId && quiz.quizId === started.quizId);
    if (earlier && started && startedQuiz) {
      earlier.status = "pending"; earlier.details = [];
      steps.push(earlier);
      entries.push({ paper, absolute: item.absolute, ...started, title: startedQuiz.title, task: earlier, staticDone: true });
      continue;
    }
    const plan = planArchiveImport(paper, existing, takenIds);
    if ("skip" in plan) {
      skipped += 1;
      log(`${item.file}: skipped, ${plan.skip}.`);
      continue;
    }
    const task = earlier && earlier.status !== "skipped" ? earlier : createJobTask(id, `${plan.import.title} · ${item.file}`);
    if (task.status !== "pending") { task.status = "pending"; task.details = []; task.completed = 0; }
    steps.push(task);
    entries.push({ paper, absolute: item.absolute, ...plan.import, task });
    // Count the planned quiz so a second paper of the same slot is skipped too.
    existing.push({ topicId: plan.import.topicId, quizId: plan.import.quizId, title: plan.import.title, year: paper.year, sourceSha256: paper.sha256 });
  }
  job.steps = steps;
  if (skipped) log(`Skipped ${skipped} papers already in V3 or ambiguous; they are not listed as tasks.`);
  log(`${archive.length} archive papers: ${entries.length} to import, ${finishedEarlier} imported earlier by this job.`);
  await persist();

  const staticPhases = pdfImportSteps();
  const phaseCount = staticPhases.length + 2;
  type Entry = (typeof entries)[number];
  // Workers share topic creation and quiz ordering, so each topic is created once and orders stay unique.
  const topicCreation = new Map<string, Promise<string>>();
  const topicDirectory = (entry: Entry) => {
    if (!topicCreation.has(entry.topicId)) topicCreation.set(entry.topicId, ensureTopic(root, entry.topicId, topics, entry.paper.level));
    return topicCreation.get(entry.topicId)!;
  };
  const nextOrder = new Map<string, number>();
  const reserveOrder = async (topicId: string, directory: string) => {
    if (!nextOrder.has(topicId))
      nextOrder.set(topicId, (await fs.readdir(path.join(directory, "quizzes"), { withFileTypes: true })).filter((item) => item.isDirectory()).length);
    const order = nextOrder.get(topicId)!;
    nextOrder.set(topicId, order + 1);
    return order;
  };
  const progressFor = (task: DeploymentJobReportStep) => (phase: number, fraction = 0) => {
    task.completed = Math.max(task.completed ?? 0, Math.min(99, (phase + Math.min(1, Math.max(0, fraction))) * 100 / phaseCount));
  };
  const noteFor = (entry: Entry) => async (message: string) => {
    entry.task.details.push(message); log(`${entry.topicId}/${entry.quizId}: ${message}`); await persist();
  };
  const stopped = async (entry: Entry, message: string) => { entry.task.status = "pending"; entry.task.details.push(message); await persist(); };
  const failed = async (entry: Entry, error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    if (!running()) return stopped(entry, `Stopped: ${message}`);
    finishJobTask(entry.task, "failed", [...entry.task.details, message]);
    log(`${entry.topicId}/${entry.quizId}: ${message}`, "stderr");
    await persist();
  };

  /** Saves the static quiz before dynamic generation for this paper. */
  const importStatic = async (entry: Entry, codex: CliAiProvider) => {
    const { task, paper, topicId, quizId, title } = entry;
    const key = `${topicId}/${quizId}`;
    startJobTask(task);
    task.total = 100; task.completed = 0;
    const note = noteFor(entry);
    const updateProgress = progressFor(task);
    let phaseIndex = 0;
    try {
      const directory = await topicDirectory(entry);
      const destination = path.join(directory, "quizzes", quizId);
      if (await exists(destination)) throw new Error(`${path.relative(root, destination)} already exists.`);
      await note(`Importing ${paper.file} as "${title}".`);
      const order = await reserveOrder(topicId, directory);
      await withGroupedContentV3(root, async () => {
        const topicDocument = JSON.parse(await fs.readFile(contentTopicManifestPath(root, topicId), "utf8"));
        const topic = (topicDocument.type === "topic" ? topicDocument.fields : topicDocument) as { grades?: unknown };
        // Each paper gets its own checkpoint folder, so parallel imports never share staging files.
        await reimportPdfQuiz(root, contentTopicManifestPath(root, topicId), `${job.id}-${quizId}`.replace(/[^a-z0-9-]/gi, "-"), codex, () => !running(), {
          previouslyCompleted: () => false,
          start: (phase) => { phaseIndex = staticPhases.findIndex((step) => step.id === phase); updateProgress(phaseIndex); return note(`Starting ${phase}.`); },
          reuse: (phase, message) => { phaseIndex = staticPhases.findIndex((step) => step.id === phase); updateProgress(phaseIndex + 1); return note(message); },
          update: (message, completed, total) => { if (completed !== undefined && total) updateProgress(phaseIndex, completed / total); return note(message); },
          done: (message) => { updateProgress(phaseIndex + 1); return note(message); },
          activity: (message) => { log(`${key}: ${message}`); void persist().catch(() => undefined); },
          stop: () => {},
        }, destination, {
          sourcePdfPath: entry.absolute,
          topicId,
          resultDataset: "v3",
          quiz: {
            schemaVersion: 2, id: quizId, topicId, type: "competition-paper", title, description: "", sharedCode: "",
            grade: Array.isArray(topic.grades) && topic.grades.length ? topic.grades.join("–") : kangarooLevelGrade(paper.level),
            round: "main", year: String(paper.year), supportedLanguages: ["en", "vi"], status: "draft", order,
          } as ContentV2Quiz,
        });
      });
      if (!running()) return stopped(entry, "Stopped; this paper starts again on resume.");
      task.resultRoute = groupedQuizQuestionsRoute(root, directory, quizId);
      entry.staticDone = true;
      updateProgress(staticPhases.length);
      await note("Static import saved. Continuing with dynamic questions.");
    } catch (error) { await failed(entry, error); }
  };

  /** Generates and validates dynamic questions for a saved quiz. */
  const finishDynamic = async (entry: Entry, codex: CliAiProvider) => {
    const { task, topicId, quizId } = entry;
    const key = `${topicId}/${quizId}`;
    if (task.status !== "running") startJobTask(task);
    task.total = 100;
    const note = noteFor(entry);
    const updateProgress = progressFor(task);
    updateProgress(staticPhases.length);
    try {
      const destination = path.join(await topicDirectory(entry), "quizzes", quizId);
      if (await hasCompleteV3DynamicQuestions(destination)) await note("Dynamic questions are already complete.");
      else {
        await note("Generating dynamic questions.");
        await generateV3DynamicQuestions(destination, codex, () => !running(), (message, completed, total) => {
          if (completed !== undefined && total) updateProgress(staticPhases.length, completed / total);
          return note(message);
        }, (message) => { if (running()) { log(`${key}: Dynamic generation · ${message}`); void persist().catch(() => undefined); } });
      }
      if (!running()) return stopped(entry, "Stopped during dynamic generation; the static quiz is saved and dynamic generation continues on resume.");
      updateProgress(staticPhases.length + 1);
      const failures = await validateV3DynamicQuestions(destination, codex, validatePreview, () => !running(), (message, completed, total) => {
        if (total) updateProgress(staticPhases.length + 1, completed / total);
        return note(message);
      });
      if (!running()) return stopped(entry, "Stopped during validation; it runs again on resume.");
      if (failures) await note(`${failures} dynamic questions need review in the V3 quiz.`);
      task.completed = task.total;
      finishJobTask(task, "completed", task.details);
      await note(`Saved to ${path.relative(root, destination)}.`);
    } catch (error) { await failed(entry, error); }
  };

  /** Runs `work` over the entries with archiveImportConcurrency workers, each with its own AI provider. */
  const runPool = async (queue: Entry[], work: (entry: Entry, codex: CliAiProvider) => Promise<void>) => {
    let next = 0;
    const workers = Array.from({ length: Math.min(archiveImportConcurrency, queue.length) }, async () => {
      const codex = createCodex();
      while (running() && next < queue.length) await work(queue[next++], codex);
    });
    const results = await Promise.allSettled(workers);
    const rejected = results.find((result) => result.status === "rejected");
    if (rejected && running()) throw (rejected as PromiseRejectedResult).reason;
  };

  const queue = [...entries.filter(entry => entry.staticDone), ...entries.filter(entry => !entry.staticDone)];
  if (queue.length) log(`Importing ${queue.length} papers end to end, ${archiveImportConcurrency} at a time.`);
  await runPool(queue, async (entry, codex) => {
    if (!entry.staticDone) await importStatic(entry, codex);
    if (running() && entry.staticDone && entry.task.status !== "failed")
      await finishDynamic(entry, codex);
  });
  if (!running()) return;
  const failedCount = entries.filter((entry) => entry.task.status === "failed").length;
  if (failedCount) throw new Error(`${failedCount} papers failed. Retry the job to try them again; imported quizzes are kept.`);
}

function kangarooLevelGrade(level: KangarooLevel): string {
  return { "pre-ecolier": "1–2", ecolier: "3–4", benjamin: "5–6", cadet: "7–8", junior: "9–10", student: "11–12" }[level];
}
