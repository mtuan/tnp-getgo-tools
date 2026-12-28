import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { DeploymentJobReportStep, DynamicQuestionAiJob } from "../../../shared/domain/models.js";
import { competitionQuestionV2Schema, contentV2QuizSchema, type ContentV2Quiz } from "../../topics/domain/content-v2.js";
import { missingStaticReviewFields, staticReviewAnswerIssues } from "../../topics/domain/static-review-missing-content.js";
import { needsPdfSourceReview } from "../../ai/main/pdf-import-tolerance.js";
import { archivedQuizRouteParts, groupedContentV3Folders, groupedQuizQuestionsRoute, withGroupedContentV3 } from "../../topics/repository/content-source.js";
import { contentTopicManifestPath } from "../../topics/repository/content-v2-repository.js";
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js";
import type { CliAiProvider } from "../../ai/main/cli-ai-provider.js";
import type { DynamicPreviewValidator } from "../../ai/main/dynamic-preview-validation.js";
import { reimportSavedPdfQuiz } from "../../ai/main/pdf-quiz-full-reimport.js";
import { pdfImportSteps } from "../../ai/main/pdf-import-progress.js";
import { reimportPdfQuiz } from "../../ai/main/pdf-quiz-reimport.js";
import { splitImportedExams } from "../../ai/main/pdf-quiz-create.js";
import { generateV3DynamicQuestions, hasCompleteV3DynamicQuestions, validateV3DynamicQuestions } from "../../ai/main/content-v3-dynamic.js";
import {
  archiveContestFolder, archiveLevelTitle, archiveTopicId, kangarooLevels, planArchiveImport, type ArchivePaper, type ExistingV3Quiz, type KangarooLevel,
} from "../domain/source-pdf-sync.js";
import { titleGrade } from "../domain/archive-quiz-name.js";
import { archiveImportMatcher, archiveImportWithDynamic } from "../domain/source-pdf-browser.js";
import { normalizeRound, roundOfFolder, standardRoundTitles } from "../../topics/domain/contest-rounds.js";
import { contestTopicMetadata, levelMetadata, roundMetadata } from "../../topics/domain/contest-metadata.js";
import { seamoXRound } from "../../topics/domain/contest-source-candidates.js";
import { readArchive } from "./archive-papers.js";
import { liveUsageLimitResumeAt } from "../../ai/main/usage-limit-auto-resume.js";

const sha256 = async (file: string) => createHash("sha256").update(await fs.readFile(file)).digest("hex");
const exists = (file: string) => fs.access(file).then(() => true, () => false);
/** Papers imported at the same time, each with its own AI provider. */
const archiveImportConcurrency = 3;

/** Existing V3 contest quizzes (any "<contest>-main-<level>" topic) with their title, year and source PDF hash. */
async function existingV3Quizzes(root: string): Promise<{ quizzes: ExistingV3Quiz[]; topics: Map<string, string>; exactSources: Map<string, string> }> {
  return withGroupedContentV3(root, async () => {
    const index = groupedContentV3Folders();
    const topics = new Map([...(index?.topics ?? new Map())].filter(([id]) => contestTopic.test(id)).map(([id, node]) => [id, node.directory]));
    const quizzes: ExistingV3Quiz[] = [];
    const exactSources = new Map<string, string>();
    // A quiz split from a multi-exam PDF sits in a folder (a topic) inside its contest topic.
    const contestAncestor = (topicId: string | undefined) => {
      for (let id = topicId, depth = 0; id && depth < 8; id = index?.topics.get(id)?.parentTopicId, depth++)
        if (contestTopic.test(id)) return id;
      return undefined;
    };
    for (const node of index?.quizzes.values() ?? []) {
      const contestTopicId = contestAncestor(node.parentTopicId);
      if (!contestTopicId) continue;
      const fields = node.fields as { title?: unknown; year?: unknown };
      const pdf = path.join(node.directory, "source.pdf");
      const bundle = JSON.parse(await fs.readFile(path.join(node.directory, "source-bundle.json"), "utf8").catch(() => "null"));
      const canonical = typeof bundle?.canonicalSource === "string" ? path.join(root, bundle.canonicalSource) : null;
      const storedSha = await exists(pdf) ? await sha256(pdf) : undefined;
      if (storedSha) exactSources.set(`${node.parentTopicId}/${node.id}`, storedSha);
      // A split exam keeps only its own pages; the bundle records the PDF it was cut from.
      const originalSha256 = typeof bundle?.originalSha256 === "string" ? bundle.originalSha256 : undefined;
      const sourceSha256 = canonical && await exists(canonical) ? await sha256(canonical) : originalSha256 ?? storedSha;
      quizzes.push({
        topicId: contestTopicId, quizId: node.id, title: String(fields.title ?? node.id), year: fields.year === "" || fields.year == null ? undefined : Number(fields.year),
        sourceSha256,
      });
    }
    return { quizzes, topics, exactSources };
  });
}

/** Contest topics the archive import reads and writes: ikmc-main-benjamin, iksc-main-cadet, hippo-main, mathx-vn-main, … */
const contestTopic = /^[a-z0-9]+(?:-[a-z0-9]+)*?-main(?:-[a-z0-9-]+)?$/;

type TopicFields = Record<string, unknown>;

/** A topic folder's fields: its topic.json, or the fields of its manifest.json. */
async function readTopicFields(directory: string): Promise<TopicFields> {
  const legacy = await fs.readFile(path.join(directory, "topic.json"), "utf8").catch(() => null);
  if (legacy) return JSON.parse(legacy);
  const manifest = JSON.parse(await fs.readFile(path.join(directory, "manifest.json"), "utf8"));
  return manifest.fields ?? manifest;
}

/** SEAMO's archive keeps X papers as levels ("x-paper-a"): Paper A of the SEAMO X round. */
function paperRound(paper: ArchivePaper): { round: string; level?: string } {
  const inner = paper.contest === "seamo" ? /^x-(paper-[a-f])$/.exec(paper.level ?? "")?.[1] : undefined;
  return inner ? { round: seamoXRound, level: inner } : { round: paper.round ?? "", level: paper.level };
}

/**
 * The folder a round's topics are in: the contest's round folder of that round ("SEAMO/SEAMO X", "ITMC/Round 1"), a new one
 * named after the round, or the contest folder itself for the main round of a contest that keeps none.
 */
async function roundDirectory(contestDirectory: string, contest: string, round: string, topics: Map<string, string>): Promise<string> {
  const topicDirectories = new Set(topics.values());
  for (const entry of await fs.readdir(contestDirectory, { withFileTypes: true }).catch(() => [])) {
    const directory = path.join(contestDirectory, entry.name);
    if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "source-bundles" || topicDirectories.has(directory) || await exists(path.join(directory, "quizzes"))) continue;
    if (normalizeRound(contest, roundOfFolder(entry.name)) === round) return directory;
  }
  return round ? path.join(contestDirectory, round) : contestDirectory;
}

/** A title's parts by language: "SEAMO · National Round · PAPER A" → its last part is the level. */
const titleParts = (title: unknown, language: "en" | "vi"): string[] => {
  const value = typeof title === "string" ? title : (title as { en?: string; vi?: string } | undefined)?.[language] ?? "";
  return value.split(" · ").filter(Boolean);
};

/** Another round's topic of a level: the level's main-round topic, named and grouped like the topics beside it, never published. */
async function roundTopic(paper: ArchivePaper, topicId: string, round: string, levelTopic: TopicFields, directory: string, topics: Map<string, string>): Promise<TopicFields> {
  const beside = [...topics.values()].find(item => path.dirname(item) === directory);
  const sibling = beside ? await readTopicFields(beside) : undefined;
  const contest = archiveContestFolder(paper.contest);
  const names = standardRoundTitles(contest)[round] ?? { en: round, vi: round };
  const title = (language: "en" | "vi") => [...(sibling ? titleParts(sibling.title, language).slice(0, -1) : [contest, names[language]]),
    titleParts(levelTopic.title, language).at(-1) ?? archiveLevelTitle(paper.level ?? "")].join(" · ");
  const { publishedHash: _hash, publishedAt: _at, ...fields } = levelTopic;
  const { publishedHash: _marketHash, publishedAt: _marketAt, ...marketplace } = (fields.marketplace ?? {}) as TopicFields;
  return { ...fields, id: topicId, title: { en: title("en"), vi: title("vi") }, status: "draft",
    order: typeof sibling?.order === "number" ? sibling.order : fields.order ?? 0, rounds: sibling?.rounds ?? [roundMetadata(contest, round)],
    ...(fields.marketplace ? { marketplace: { ...marketplace, state: "unlisted", listed: false } } : {}) };
}

/**
 * Creates the paper's topic in its round's folder (content-v3/<CONTEST>[/<round>]/<topicId>) from the content-v2 topic
 * metadata, or from the same level of the contest's main round. Any other topic is only a template for settings such as
 * pricing: its names, subject, rounds, grades and tags belong to its own contest and are never copied.
 */
export async function ensureTopic(root: string, paper: ArchivePaper, topicId: string, topics: Map<string, string>): Promise<string> {
  const known = topics.get(topicId);
  if (known) return known;
  const contest = paper.contest || "ikmc";
  const { round, level } = paperRound(paper);
  const parent = await roundDirectory(path.join(root, "content-v3", archiveContestFolder(contest)), contest, round, topics);
  const destination = path.join(parent, topicId);
  const v2 = path.join(root, "content-v2", "topics", topicId, "topic.json");
  const levelTopic = round ? topics.get(archiveTopicId(contest, level)) : undefined;
  let topic: TopicFields;
  if (await exists(v2)) topic = JSON.parse(await fs.readFile(v2, "utf8"));
  else if (levelTopic) topic = await roundTopic(paper, topicId, round, await readTopicFields(levelTopic), parent, topics);
  else {
    const ids = [...topics.keys()];
    const template = (level && ids.find(id => id.endsWith(`-main-${level}`)))
      || ids.find(id => id.startsWith(`${contest}-main`)) || ids[0];
    if (!template) throw new Error(`No V3 contest topic exists to copy for ${topicId}.`);
    const { publishedHash: _hash, publishedAt: _at, src: _src, source: _source, ...settings } = await readTopicFields(topics.get(template)!);
    const { publishedHash: _marketHash, publishedAt: _marketAt, ...marketplace } = (settings.marketplace ?? {}) as TopicFields;
    const levelOrder = kangarooLevels.indexOf(level as KangarooLevel);
    // The coverage table reads the level from the title's last part, so a round is named before it.
    const { marketplace: names, ...metadata } = contestTopicMetadata(archiveContestFolder(contest), round, level);
    topic = {
      ...settings, ...metadata, id: topicId, status: "draft",
      marketplace: { ...marketplace, ...names, state: "unlisted", listed: false },
      order: levelOrder >= 0 ? levelOrder : ids.filter(id => id.startsWith(`${contest}-main`)).length,
    };
  }
  await fs.mkdir(path.join(destination, "quizzes"), { recursive: true });
  await fs.writeFile(path.join(destination, "topic.json"), `${JSON.stringify(topic, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  topics.set(topicId, destination);
  return destination;
}

/**
 * Imports every paper in the sources/ contest archives (ikmc, iksc, iklc, …) that is not yet a V3 quiz. Each paper is one task. Completed tasks stay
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
  log("Reading the sources/ archives and existing V3 quizzes.");
  await persist();

  const papers = await readArchive(root);
  const matchesSelection = archiveImportMatcher(job.input.context);
  const archive = papers.filter(paper => matchesSelection(paper.file));
  if (!archive.length) throw new Error("No archive papers match the import selection.");
  const { quizzes: existing, topics, exactSources } = await existingV3Quizzes(root);
  const takenIds = new Set(existing.map((quiz) => `${quiz.topicId}/${quiz.quizId}`));
  const entries: Array<{ paper: ArchivePaper; absolute: string; topicId: string; quizId: string; title: string; fromFile?: true; task: DeploymentJobReportStep; staticDone?: boolean; repair?: boolean;
    /** Set when the PDF held several exams and was split into a folder of quizzes. */
    split?: { route: string; count: number } }> = [];
  const steps: DeploymentJobReportStep[] = [];
  const scheduledRepairs = new Set<string>();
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
    if (earlier && started && startedQuiz && !earlier.resultRoute?.endsWith("?tab=static")) {
      earlier.status = "pending"; earlier.details = [];
      steps.push(earlier);
      entries.push({ paper, absolute: item.absolute, ...started, title: startedQuiz.title, task: earlier, staticDone: true });
      continue;
    }
    const matches = existing.filter(quiz => quiz.topicId === archiveTopicId(paper.contest, paper.level, paper.round)
      && quiz.year === paper.year && exactSources.get(`${quiz.topicId}/${quiz.quizId}`) === paper.sha256);
    const match = matches.length === 1 ? matches[0] : undefined;
    if (match) {
      const key = `${match.topicId}/${match.quizId}`;
      if (scheduledRepairs.has(key)) continue;
      scheduledRepairs.add(key);
      const task = earlier ?? createJobTask(id, `${match.title} · ${item.file}`);
      task.status = "pending";
      task.details = [];
      steps.push(task);
      entries.push({ paper, absolute: item.absolute, topicId: match.topicId, quizId: match.quizId, title: match.title, task, repair: true });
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
  log(`${archive.length} archive papers: ${entries.length} to import or repair, ${finishedEarlier} already finished by this job.`);
  await persist();

  const staticPhases = pdfImportSteps();
  // A Static-only import stops after the Static quiz is saved: no Dynamic generation or validation.
  const withDynamic = archiveImportWithDynamic(job.input.context);
  const phaseCount = staticPhases.length + (withDynamic ? 2 : 0);
  type Entry = (typeof entries)[number];
  // Workers share topic creation and quiz ordering, so each topic is created once and orders stay unique.
  const topicCreation = new Map<string, Promise<string>>();
  const topicDirectory = (entry: Entry) => {
    if (!topicCreation.has(entry.topicId)) topicCreation.set(entry.topicId, ensureTopic(root, entry.paper, entry.topicId, topics));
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
    // A usage limit with a known reset pauses the whole import instead of failing every paper after this one.
    const resumeAt = liveUsageLimitResumeAt(message);
    if (resumeAt !== undefined) {
      job.status = "paused";
      job.autoResumeAt = new Date(resumeAt).toISOString();
      log(`${entry.topicId}/${entry.quizId}: ${message}`, "stderr");
      log(`AI usage limit reached. Paused; resumes on its own at ${new Date(resumeAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.`);
      return stopped(entry, `Paused by the AI usage limit: ${message}`);
    }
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
      if (!entry.repair && await exists(destination)) throw new Error(`${path.relative(root, destination)} already exists.`);
      await note(`${entry.repair ? "Importing again from the PDF:" : "Importing"} ${paper.file} as "${title}".`);
      if (entry.fromFile) await note(`The name comes from the file: its contest, grade and round could not be read. Rename "${title}" after the import.`);
      const order = entry.repair ? 0 : await reserveOrder(topicId, directory);
      await withGroupedContentV3(root, async () => {
        const topicDocument = JSON.parse(await fs.readFile(contentTopicManifestPath(root, topicId), "utf8"));
        const topic = (topicDocument.type === "topic" ? topicDocument.fields : topicDocument) as { grades?: unknown };
        // Each paper gets its own checkpoint folder, so parallel imports never share staging files.
        const progress: Parameters<typeof reimportPdfQuiz>[5] = {
          previouslyCompleted: () => false,
          start: (phase) => { phaseIndex = staticPhases.findIndex((step) => step.id === phase); updateProgress(phaseIndex); return note(`Starting ${phase}.`); },
          reuse: (phase, message) => { phaseIndex = staticPhases.findIndex((step) => step.id === phase); updateProgress(phaseIndex + 1); return note(message); },
          update: (message, completed, total) => { if (completed !== undefined && total) updateProgress(phaseIndex, completed / total); return note(message); },
          done: (message) => { updateProgress(phaseIndex + 1); return note(message); },
          activity: (message) => { log(`${key}: ${message}`); void persist().catch(() => undefined); },
          stop: () => {},
        };
        if (entry.repair) {
          // A paper already in V3 is imported again in full; reviewed questions are kept.
          const result = await reimportSavedPdfQuiz(root, topicId, quizId, `${job.id}-${quizId}`, codex, () => !running(), progress);
          task.resultRoute = result.route;
          return;
        }
        const created = await reimportPdfQuiz(root, contentTopicManifestPath(root, topicId), `${job.id}-${quizId}`.replace(/[^a-z0-9-]/gi, "-"), codex, () => !running(), progress, destination, {
          sourcePdfPath: entry.absolute,
          topicId,
          resultDataset: "v3",
          quiz: {
            schemaVersion: 2, id: quizId, topicId, type: "competition-paper", title, description: "", sharedCode: "",
            grade: titleGrade(title) || (Array.isArray(topic.grades) && topic.grades.length ? topic.grades.join("–") : kangarooLevelGrade(paper.level) || levelMetadata(paper.level ?? "").grades.join("–") || "unspecified"),
            round: "main", year: paper.year === undefined ? "" : String(paper.year), supportedLanguages: ["en", "vi"], status: "draft", order,
          } as ContentV2Quiz,
        });
        // A PDF holding several exams (numbering restarts at 1) becomes a folder with one quiz per exam.
        const split = await splitImportedExams(root, destination, quizId, created, progress);
        if ("split" in split && split.split) entry.split = { route: split.route, count: split.split.quizzes.length };
      });
      if (!running()) return stopped(entry, "Stopped; this paper starts again on resume.");
      if (entry.repair) {
        entry.staticDone = true;
        await note(withDynamic ? "Static reimported. Continuing with Dynamic." : "Static reimported.");
        return;
      }
      task.resultRoute = entry.split?.route ?? groupedQuizQuestionsRoute(root, directory, quizId);
      entry.staticDone = true;
      updateProgress(staticPhases.length);
      await note(withDynamic ? "Static import saved. Continuing with dynamic questions." : "Static import saved.");
    } catch (error) { await failed(entry, error); }
  };

  /** Completes a paper of a Static-only import. */
  const finishStatic = async (entry: Entry) => {
    const destination = path.join(await topicDirectory(entry), "quizzes", entry.quizId);
    entry.task.completed = entry.task.total = 100;
    finishJobTask(entry.task, "completed", entry.task.details);
    if (entry.split) await noteFor(entry)(`Split into ${entry.split.count} quizzes${withDynamic ? "; run Dynamic on each quiz" : ""}.`);
    else await noteFor(entry)(`Static only: saved to ${path.relative(root, destination)} without Dynamic code.`);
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
      const blockedQuestionIds = await unresolvedArchiveStaticQuestions(destination);
      if (!blockedQuestionIds.size && await hasCompleteV3DynamicQuestions(destination)) await note("Dynamic questions are already complete.");
      else {
        await note("Generating dynamic questions.");
        await generateV3DynamicQuestions(destination, codex, () => !running(), (message, completed, total) => {
          if (completed !== undefined && total) updateProgress(staticPhases.length, completed / total);
          return note(message);
        }, (message) => { if (running()) { log(`${key}: Dynamic generation · ${message}`); void persist().catch(() => undefined); } }, blockedQuestionIds);
      }
      if (!running()) return stopped(entry, "Stopped during dynamic generation; the static quiz is saved and dynamic generation continues on resume.");
      updateProgress(staticPhases.length + 1);
      const failures = await validateV3DynamicQuestions(destination, codex, validatePreview, () => !running(), (message, completed, total) => {
        if (total) updateProgress(staticPhases.length + 1, completed / total);
        return note(message);
      }, blockedQuestionIds);
      if (!running()) return stopped(entry, "Stopped during validation; it runs again on resume.");
      if (failures) await note(`Draft saved. ${failures} questions still need review before their Dynamic versions are ready.`);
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
      await (withDynamic && !entry.split ? finishDynamic(entry, codex) : finishStatic(entry));
  });
  if (!running()) return;
  const failedCount = entries.filter((entry) => entry.task.status === "failed").length;
  if (failedCount) throw new Error(`${failedCount} papers failed. Retry the job to try them again; imported quizzes are kept.`);
}

/** Find questions whose Static content is insufficient for Dynamic generation. */
export async function unresolvedArchiveStaticQuestions(directory: string) {
  const manifest = await fs.readFile(path.join(directory, "manifest.json"), "utf8").then(JSON.parse).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  const quiz = contentV2QuizSchema.parse(manifest?.fields
    ?? JSON.parse(await fs.readFile(path.join(directory, "quiz.json"), "utf8")));
  if (quiz.type !== "competition-paper") throw new Error("A competition paper is required.");
  const languages = quiz.supportedLanguages ?? ["en", "vi"];
  const questionDirectory = path.join(directory, "questions");
  const files = (await fs.readdir(questionDirectory)).filter(name => /^q\d+\.json$/.test(name));
  if (!files.length) throw new Error("The saved Static draft has no question files.");
  const unresolved = new Set<string>();
  for (const file of files) {
    const question = competitionQuestionV2Schema.parse(JSON.parse(await fs.readFile(path.join(questionDirectory, file), "utf8")));
    const record = { question_no: question.order + 1, text_en: question.text.en, text_vn: question.text.vi,
      explanation: question.explanation, answer: question.answer };
    const { invalidAnswer, emptyChoices } = staticReviewAnswerIssues(record);
    if (missingStaticReviewFields(record, languages).length || invalidAnswer || emptyChoices.length
      || needsPdfSourceReview(question) || question.feedback?.issues.includes("missing-image")) unresolved.add(question.id);
  }
  return unresolved;
}

/** Grades of a Kangaroo level; "" for other levels, whose topic grades are used instead. */
function kangarooLevelGrade(level: string | undefined): string {
  return ({ "pre-ecolier": "1–2", ecolier: "3–4", benjamin: "5–6", cadet: "7–8", junior: "9–10", student: "11–12" } as Record<string, string>)[level ?? ""] ?? "";
}
