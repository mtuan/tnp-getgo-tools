import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { DeploymentJobReportStep, DynamicQuestionAiJob } from "../../../shared/domain/models.js";
import type { ContentV2Quiz } from "../../topics/domain/content-v2.js";
import { groupedContentV3Folders, withGroupedContentV3 } from "../../topics/repository/content-source.js";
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

const sha256 = async (file: string) => createHash("sha256").update(await fs.readFile(file)).digest("hex");
const exists = (file: string) => fs.access(file).then(() => true, () => false);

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

  const archive = await readArchive(root);
  const { quizzes: existing, topics } = await existingV3Quizzes(root);
  const takenIds = new Set(existing.map((quiz) => `${quiz.topicId}/${quiz.quizId}`));
  const entries: Array<{ paper: ArchivePaper; absolute: string; topicId: string; quizId: string; title: string; task: DeploymentJobReportStep; staticDone?: boolean }> = [];
  const steps: DeploymentJobReportStep[] = [];
  let skipped = 0;
  for (const item of archive) {
    if (!running()) return;
    const id = item.file;
    const earlier = previous.get(id);
    if (earlier?.status === "completed") { steps.push(earlier); continue; }
    const paper: ArchivePaper = { ...item, sha256: await sha256(item.absolute) };
    // A paper stopped after its static import: finish its dynamic questions instead of skipping it as a duplicate.
    const started = earlier?.resultRoute ? /^\/v2\/topics\/content-v3\/([a-z0-9_-]+)\/quizzes\/([a-z0-9_-]+)/.exec(earlier.resultRoute) : null;
    const startedQuiz = started && existing.find((quiz) => quiz.topicId === started[1] && quiz.quizId === started[2]);
    if (earlier && started && startedQuiz) {
      earlier.status = "pending"; earlier.details = [];
      steps.push(earlier);
      entries.push({ paper, absolute: item.absolute, topicId: started[1], quizId: started[2], title: startedQuiz.title, task: earlier, staticDone: true });
      continue;
    }
    const plan = planArchiveImport(paper, existing, takenIds);
    if ("skip" in plan) {
      skipped += 1;
      const task = earlier ?? createJobTask(id, `${item.file}`);
      finishJobTask(task, "skipped", [`Skipped: ${plan.skip}.`]);
      steps.push(task);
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
  log(`${archive.length} archive papers: ${entries.length} to import, ${skipped} already in V3 or ambiguous, ${steps.length - entries.length - skipped} imported earlier.`);
  await persist();

  const staticPhases = pdfImportSteps();
  const phaseCount = staticPhases.length + 2;
  const codex = createCodex();
  for (const entry of entries) {
    if (!running()) break;
    const { task, paper, topicId, quizId, title } = entry;
    const key = `${topicId}/${quizId}`;
    startJobTask(task);
    task.total = 100; task.completed = 0;
    const note = async (message: string) => { task.details.push(message); log(`${key}: ${message}`); await persist(); };
    let phaseIndex = 0;
    const updateProgress = (phase: number, fraction = 0) => {
      task.completed = Math.max(task.completed ?? 0, Math.min(99, (phase + Math.min(1, Math.max(0, fraction))) * 100 / phaseCount));
    };
    try {
      const topicDirectory = await ensureTopic(root, topicId, topics, paper.level);
      const destination = path.join(topicDirectory, "quizzes", quizId);
      if (entry.staticDone) await note(`Resuming "${title}" after its static import.`);
      else if (await exists(destination)) throw new Error(`${path.relative(root, destination)} already exists.`);
      else await note(`Importing ${paper.file} as "${title}".`);
      if (!entry.staticDone) await withGroupedContentV3(root, async () => {
        const topicDocument = JSON.parse(await fs.readFile(contentTopicManifestPath(root, topicId), "utf8"));
        const topic = (topicDocument.type === "topic" ? topicDocument.fields : topicDocument) as { grades?: unknown };
        const order = (await fs.readdir(path.join(topicDirectory, "quizzes"), { withFileTypes: true })).filter((item) => item.isDirectory()).length;
        await reimportPdfQuiz(root, contentTopicManifestPath(root, topicId), job.id, codex, () => !running(), {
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
      if (!running()) { task.status = "pending"; task.details.push("Stopped; this paper starts again on resume."); await persist(); break; }
      task.resultRoute = `/v2/topics/content-v3/${topicId}/quizzes/${quizId}?tab=questions`;
      await persist();
      updateProgress(staticPhases.length);
      if (entry.staticDone && await hasCompleteV3DynamicQuestions(destination)) await note("Dynamic questions are already complete.");
      else {
      await note("Static phase complete. Generating dynamic questions.");
      await generateV3DynamicQuestions(destination, codex, () => !running(), (message, completed, total) => {
        if (completed !== undefined && total) updateProgress(staticPhases.length, completed / total);
        return note(message);
      }, (message) => { if (running()) { log(`${key}: Dynamic generation · ${message}`); void persist().catch(() => undefined); } });
      }
      if (!running()) { task.status = "pending"; task.details.push("Stopped during dynamic generation; the static quiz is saved and dynamic generation continues on resume."); await persist(); break; }
      updateProgress(staticPhases.length + 1);
      const failures = await validateV3DynamicQuestions(destination, codex, validatePreview, () => !running(), (message, completed, total) => {
        if (total) updateProgress(staticPhases.length + 1, completed / total);
        return note(message);
      });
      if (failures) await note(`${failures} dynamic questions need review in the V3 quiz.`);
      task.completed = task.total;
      finishJobTask(task, "completed", task.details);
      await note(`Saved to ${path.relative(root, destination)}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!running()) { task.status = "pending"; task.details.push(`Stopped: ${message}`); await persist(); break; }
      finishJobTask(task, "failed", [...task.details, message]);
      log(`${key}: ${message}`, "stderr");
      await persist();
    }
  }
  if (!running()) return;
  const failed = entries.filter((entry) => entry.task.status === "failed").length;
  if (failed) throw new Error(`${failed} papers failed. Retry the job to try them again; imported quizzes are kept.`);
}

function kangarooLevelGrade(level: KangarooLevel): string {
  return { "pre-ecolier": "1–2", ecolier: "3–4", benjamin: "5–6", cadet: "7–8", junior: "9–10", student: "11–12" }[level];
}
