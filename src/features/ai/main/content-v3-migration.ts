import { promises as fs } from "node:fs";
import path from "node:path";
import type { DeploymentJobReportStep, DynamicQuestionAiJob } from "../../../shared/domain/models.js";
import { archivedQuizRouteParts, contentTopicsRoot, getGoContentSource, groupedContentTopics, groupedQuizQuestionsRoute, withGroupedContentV3 } from "../../topics/repository/content-source.js";
import { resolveContentV2QuizSourcePdf } from "../../topics/repository/content-v2-repository.js";
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js";
import type { DynamicPreviewValidator } from "./dynamic-preview-validation.js";
import type { CliAiProvider } from "./cli-ai-provider.js";
import { planV3QuizIds } from "../domain/v3-quiz-identity.js";
import { pdfImportSteps } from "./pdf-import-progress.js";
import { reimportPdfQuiz } from "./pdf-quiz-reimport.js";
import { generateV3DynamicQuestions, hasCompleteV3DynamicQuestions, validateV3DynamicQuestions } from "./content-v3-dynamic.js";
import type { LocalizedText } from "../../../shared/domain/localized-text.js";

function topicDisplayTitle(value: unknown): LocalizedText | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (value && typeof value === "object" && "en" in value && "vi" in value &&
    typeof value.en === "string" && typeof value.vi === "string") return { en: value.en, vi: value.vi };
}

export async function hydrateV3MigrationTopicTitles(root: string, jobs: DynamicQuestionAiJob[]) {
  const titles = new Map<string, Promise<LocalizedText | undefined>>();
  await Promise.all(jobs.filter(job => job.operation === "content-v3-migration").flatMap(job =>
    (job.steps ?? []).filter(task => !task.topicTitle).map(async task => {
      const topic = /^([a-z][a-z0-9_-]*)\/[a-z][a-z0-9_-]*$/.exec(task.id)?.[1];
      if (!topic) return;
      let title = titles.get(topic);
      if (!title) {
        title = fs.readFile(path.join(root, "content-v2", "topics", topic, "topic.json"), "utf8")
          .then(value => topicDisplayTitle(JSON.parse(value).title)).catch(() => undefined);
        titles.set(topic, title);
      }
      task.topicTitle = await title;
    })));
}

async function folders(directory: string) {
  return (await fs.readdir(directory, { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && /^[a-z][a-z0-9_-]*$/.test(entry.name))
    .map(entry => entry.name).sort();
}

async function existingQuizIds(topicDirectory: string) {
  const quizzesRoot = path.join(topicDirectory, "quizzes");
  const ids = await folders(quizzesRoot).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const entries = await Promise.all(ids.map(async id => {
    const manifest = JSON.parse(await fs.readFile(path.join(quizzesRoot, id, "quiz.json"), "utf8"));
    return [typeof manifest.v3SourceQuizId === "string" ? manifest.v3SourceQuizId : id, id] as const;
  }));
  return new Map(entries);
}

export async function hydrateV3QuizJobRoutes(root: string, jobs: DynamicQuestionAiJob[]) {
  await withGroupedContentV3(root, async () => {
    const byTopic = new Map<string, Promise<Map<string, string>>>();
    const find = async (topic: string, quiz: string) => {
      const directory = groupedContentTopics()?.get(topic);
      if (!directory) return undefined;
      if (!byTopic.has(topic))
        byTopic.set(topic, existingQuizIds(directory).catch(() => new Map<string, string>()));
      const destination = (await byTopic.get(topic))?.get(quiz);
      return destination && destination !== quiz ? { directory, destination } : undefined;
    };
    await Promise.all(jobs.map(async job => {
      if (job.operation === "archive-v3-import") {
        const topics = groupedContentTopics();
        for (const task of job.steps ?? []) {
          const target = archivedQuizRouteParts(task.resultRoute);
          const directory = target && topics?.get(target.topicId);
          if (target && directory)
            task.resultRoute = groupedQuizQuestionsRoute(root, directory, target.quizId);
        }
        return;
      }
      if (job.operation === "content-v3-migration") {
        await Promise.all((job.steps ?? []).map(async task => {
          const [topic, quiz] = task.id.split("/");
          if (!quiz || (!task.resultRoute && task.status !== "completed")) return;
          const renamed = await find(topic, quiz);
          if (renamed) task.resultRoute = `/v2/topics/content-v3/${topic}/quizzes/${renamed.destination}?tab=questions`;
        }));
        return;
      }
      const route = /^(\/v2\/topics\/content-v3\/([a-z0-9_-]+)\/quizzes\/)([a-z0-9_-]+)(?=\/|\?|$)/.exec(job.input.route);
      if (!route) return;
      const renamed = await find(route[2], route[3]);
      if (!renamed) return;
      job.input.route = route[1] + renamed.destination + job.input.route.slice(route[0].length);
      if (job.input.manifestPath)
        job.input.manifestPath = path.join(renamed.directory, "quizzes", renamed.destination, "quiz.json");
    }));
  });
}

async function groupedTopicDirectory(root: string, topic: string, contestId: unknown, moveLegacy = false) {
  const family = typeof contestId === "string" && /^[a-z][a-z0-9_-]*$/i.test(contestId)
    ? contestId : topic.split("-")[0];
  const familyFolder = family.toUpperCase();
  const group = path.join(root, familyFolder);
  const destination = path.join(group, topic);
  const candidates = [destination, path.join(root, "topics", familyFolder, topic), path.join(root, "topics", topic)];
  const existing: string[] = [];
  for (const candidate of candidates) {
    try {
      if (!(await fs.lstat(candidate)).isDirectory())
        throw new Error(`Expected a topic directory at ${candidate}.`);
      existing.push(candidate);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  if (existing.length > 1)
    throw new Error(`Multiple v3 folders exist for ${topic}. Resolve the duplicate before migrating.`);
  const [previous] = existing;
  if (!moveLegacy) return previous ?? destination;
  if (previous && previous !== destination) {
    await fs.mkdir(group, { recursive: true });
    await fs.rename(previous, destination);
  }
  return destination;
}

export async function migrateContentV3(
  root: string, topicIds: string[] | undefined, job: DynamicQuestionAiJob,
  createCodex: () => CliAiProvider, validatePreview: DynamicPreviewValidator, persist: () => Promise<void>,
) {
  if (getGoContentSource() !== "content-v2")
    throw new Error("V3 migration requires content-v2 as the configured source.");
  const sourceRoot = contentTopicsRoot(root);
  const destinationRoot = path.join(root, "content-v3");
  const cancelled = () => job.status !== "running";
  const completedTasks = (job.steps ?? []).filter(task => task.status === "completed");
  const stoppedTasks = (job.steps ?? []).filter(task => task.status === "failed");
  const stoppedById = new Map(stoppedTasks.map(task => [task.id, task]));
  job.logs ??= [];
  const log = (message: string, stream: "system" | "stderr" = "system") =>
    job.logs!.push({ timestamp: new Date().toISOString(), stream, message });
  log("Scanning topics and quizzes for source PDFs.");
  await persist();
  const entries: Array<{
    topic: string;
    destinationId: string;
    directory: string;
    manifest: string;
    contestId: unknown;
    task: DeploymentJobReportStep;
  }> = [];
  const completedIds = new Set(completedTasks.map(task => task.id));
  let eligibilityFailures = 0;
  for (const topic of topicIds ?? await folders(sourceRoot)) {
    if (cancelled()) return;
    const directory = path.join(sourceRoot, topic);
    const metadata = JSON.parse(await fs.readFile(path.join(directory, "topic.json"), "utf8")) as { deprecated?: boolean; title?: unknown; contestId?: unknown };
    if (metadata.deprecated === true) {
      log(`${topic}: skipped deprecated topic.`);
      continue;
    }
    const quizzes = await folders(path.join(directory, "quizzes")).catch(error => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    const topicTitle = topicDisplayTitle(metadata.title);
    let scanDestination: string | undefined;
    let plannedIds: Map<string, string> | undefined;
    for (const quiz of quizzes) {
      if (cancelled()) return;
      const key = `${topic}/${quiz}`;
      if (completedIds.has(key) || (job.input.migrationTaskId && job.input.migrationTaskId !== key)) continue;
      const manifest = path.join(directory, "quizzes", quiz, "quiz.json");
      try {
        const quizMetadata = JSON.parse(await fs.readFile(manifest, "utf8")) as { deprecated?: boolean };
        if (quizMetadata.deprecated === true) {
          log(`${key}: skipped deprecated quiz.`);
          continue;
        }
        if (!await resolveContentV2QuizSourcePdf(root, topic, quiz)) {
          log(`${key}: skipped because no source PDF was found.`);
          continue;
        }
        scanDestination ??= await groupedTopicDirectory(destinationRoot, topic, metadata.contestId);
        if (!plannedIds) {
          const sourceIds = await Promise.all(quizzes.map(async id => {
            const source = await fs.readFile(path.join(directory, "quizzes", id, "quiz.json"), "utf8")
              .then(value => JSON.parse(value)).catch(() => null);
            return source?.deprecated === true ? [] : [id];
          }));
          plannedIds = planV3QuizIds(sourceIds.flat(), await existingQuizIds(scanDestination));
        }
        const destinationId = plannedIds.get(quiz)!;
        const destination = path.join(scanDestination, "quizzes", destinationId);
        const existing = await fs.stat(path.join(destination, "quiz.json")).then(() => true, error => {
          if (error.code === "ENOENT") return false;
          throw error;
        });
        if (existing && await hasCompleteV3DynamicQuestions(destination)) {
          log(`${key}: skipped because the V3 quiz already has validated dynamic code.`);
          continue;
        }
        entries.push({
          topic, destinationId, directory, manifest, contestId: metadata.contestId,
          task: stoppedById.get(key) ?? { ...createJobTask(key, `${topic} / ${quiz}`), topicTitle },
        });
      } catch (error) {
        eligibilityFailures++;
        log(`${key}: eligibility check failed. ${error instanceof Error ? error.message : String(error)}`, "stderr");
      }
    }
    await persist();
  }
  job.steps = [...completedTasks, ...entries.map(entry => entry.task)];
  log(`Found ${entries.length} quizzes to migrate.`);
  await persist();
  const staticPhases = pdfImportSteps();
  const phaseCount = staticPhases.length + 2;
  const topicDestinations = new Map<string, Promise<string>>();
  const migrateQuiz = async ({ topic, destinationId, directory, manifest, contestId, task }: typeof entries[number], codex: CliAiProvider) => {
    const key = task.id;
    startJobTask(task);
    const note = async (message: string) => {
      task.details.push(message);
      log(`${key}: ${message}`);
      await persist();
    };
    try {
      let preparingTopic = topicDestinations.get(topic);
      if (!preparingTopic) {
        preparingTopic = (async () => {
          const target = await groupedTopicDirectory(destinationRoot, topic, contestId, true);
          await fs.mkdir(path.join(target, "quizzes"), { recursive: true });
          for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
            if (["quizzes", "publish-state.json"].includes(entry.name) || entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
            await fs.cp(path.join(directory, entry.name), path.join(target, entry.name), {
              recursive: true, force: false, errorOnExist: false,
              filter: async source => !(await fs.lstat(source)).isSymbolicLink(),
            });
          }
          return target;
        })();
        topicDestinations.set(topic, preparingTopic);
      }
      const topicDestination = await preparingTopic;
      if (cancelled()) return;
      const destination = path.join(topicDestination, "quizzes", destinationId);
      const existing = await fs.stat(path.join(destination, "quiz.json")).then(() => true, error => {
        if (error.code === "ENOENT") return false;
        throw error;
      });
      task.total = 100;
      task.completed = 0;
      let phaseIndex = 0;
      const updateProgress = (phase: number, fraction = 0) => {
        const percent = (phase + Math.min(1, Math.max(0, fraction))) * 100 / phaseCount;
        task.completed = Math.max(task.completed ?? 0, Math.min(99, percent));
      };
      await note(existing ? "Using existing v3 quiz to fill missing dynamic code." : "Starting fresh PDF import.");
      if (!existing) await reimportPdfQuiz(root, manifest, job.id, codex, cancelled, {
        previouslyCompleted: () => false,
        start: phase => {
          phaseIndex = staticPhases.findIndex(step => step.id === phase);
          updateProgress(phaseIndex);
          return note(`Starting ${phase}.`);
        },
        reuse: (phase, message) => {
          phaseIndex = staticPhases.findIndex(step => step.id === phase);
          updateProgress(phaseIndex + 1);
          return note(message);
        },
        update: (message, completed, total) => {
          if (completed !== undefined && total) updateProgress(phaseIndex, completed / total);
          return note(message);
        },
        done: message => {
          updateProgress(phaseIndex + 1);
          return note(message);
        },
        activity: message => {
          log(`${key}: ${message}`);
          void persist().catch(error => console.error("Could not persist v3 migration activity", error));
        },
        stop: () => {},
      }, destination);
      if (cancelled()) {
        finishJobTask(task, "cancelled", task.details);
        return;
      }
      updateProgress(staticPhases.length);
      await note("Static phase complete. Starting dynamic generation in batches of up to five questions.");
      await generateV3DynamicQuestions(destination, codex, cancelled, (message, completed, total) => {
        if (completed !== undefined && total) updateProgress(staticPhases.length, completed / total);
        return note(message);
      }, message => {
        if (cancelled()) return;
        log(`${key}: Dynamic generation · ${message}`);
        void persist().catch(error => console.error("Could not persist v3 dynamic activity", error));
      });
      if (cancelled()) {
        finishJobTask(task, "cancelled", task.details);
        return;
      }
      const validationPhase = staticPhases.length + 1;
      updateProgress(validationPhase);
      await note("Dynamic generation complete. Testing original and random parameters.");
      const failures = await validateV3DynamicQuestions(destination, codex, validatePreview, cancelled, (message, completed, total) => {
        if (total) updateProgress(validationPhase, completed / total);
        return note(message);
      });
      if (cancelled()) {
        finishJobTask(task, "cancelled", task.details);
        return;
      }
      task.resultRoute = `/v2/topics/content-v3/${topic}/quizzes/${destinationId}?tab=questions`;
      if (failures) throw new Error(`${failures} dynamic questions need review. Open the V3 quiz to see the saved validation errors.`);
      task.completed = task.total;
      finishJobTask(task, "completed", task.details);
      await note(`Saved to ${path.relative(root, destination)}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      finishJobTask(task, cancelled() ? "cancelled" : "failed", [...task.details, message]);
      log(`${key}: ${message}`, "stderr");
      await persist();
    }
  };

  const workerCount = Math.min(2, entries.length);
  let nextQuiz = 0;
  const workers = Array.from({ length: workerCount }, async () => {
    const codex = createCodex();
    while (!cancelled() && nextQuiz < entries.length) {
      const entry = entries[nextQuiz++];
      if (entry.task.status === "pending") await migrateQuiz(entry, codex);
    }
    while (!cancelled()) {
      const retry = entries.find(entry => entry.task.status === "pending");
      if (!retry) return;
      await migrateQuiz(retry, codex);
    }
  });
  const results = await Promise.allSettled(workers);
  if (cancelled()) {
    for (const { task } of entries)
      if (task.status === "pending") finishJobTask(task, "skipped", ["Migration cancelled."]);
    await persist();
    return;
  }
  const rejected = results.find(result => result.status === "rejected");
  if (rejected) throw rejected.reason;
  const failed = eligibilityFailures + entries.filter(entry => entry.task.status === "failed").length;
  if (failed) throw new Error(`${failed} quizzes failed. See the job logs for details. Successful imports are available in content-v3.`);
}
