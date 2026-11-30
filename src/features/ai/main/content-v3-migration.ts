import { promises as fs } from "node:fs";
import path from "node:path";
import type { DynamicQuestionAiJob } from "../../../shared/domain/models.js";
import { contentTopicsRoot, getGoContentSource } from "../../topics/repository/content-source.js";
import { resolveContentV2QuizSourcePdf } from "../../topics/repository/content-v2-repository.js";
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js";
import type { CodexCliAiProvider } from "./codex-cli-ai.js";
import { reimportPdfQuiz } from "./pdf-quiz-reimport.js";
import { generateV3DynamicQuestions, hasCompleteV3DynamicQuestions } from "./content-v3-dynamic.js";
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

async function groupedTopicDirectory(root: string, topic: string, contestId: unknown) {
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
  if (previous && previous !== destination) {
    await fs.mkdir(group, { recursive: true });
    await fs.rename(previous, destination);
  }
  return destination;
}

export async function migrateContentV3(
  root: string, topicId: string | undefined, job: DynamicQuestionAiJob,
  codex: CodexCliAiProvider, persist: () => Promise<void>,
) {
  if (getGoContentSource() !== "content-v2")
    throw new Error("V3 migration requires content-v2 as the configured source.");
  const sourceRoot = contentTopicsRoot(root);
  const destinationRoot = path.join(root, "content-v3");
  const cancelled = () => job.status !== "running";
  job.logs = [];
  const log = (message: string, stream: "system" | "stderr" = "system") =>
    job.logs!.push({ timestamp: new Date().toISOString(), stream, message });
  log("Scanning topics and quizzes for source PDFs.");
  await persist();
  const entries = [];
  for (const topic of topicId ? [topicId] : await folders(sourceRoot)) {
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
    entries.push(...quizzes.map(quiz => ({
      topic, quiz, directory, contestId: metadata.contestId,
      task: { ...createJobTask(`${topic}/${quiz}`, `${topic} / ${quiz}`), topicTitle },
    })));
  }
  job.steps = entries.map(entry => entry.task);
  log(`Found ${entries.length} quizzes to check.`);
  await persist();
  let failed = 0;
  const copiedTopics = new Set<string>();
  const destinations = new Map<string, string>();
  for (const { topic, quiz, directory, contestId, task } of entries) {
    if (cancelled()) {
      if (task.status === "pending") finishJobTask(task, "skipped", ["Migration cancelled."]);
      continue;
    }
    const key = task.id;
    const note = async (message: string) => {
      task.details.push(message);
      log(`${key}: ${message}`);
      await persist();
    };
    try {
      const manifest = path.join(directory, "quizzes", quiz, "quiz.json");
      const metadata = JSON.parse(await fs.readFile(manifest, "utf8")) as { deprecated?: boolean };
      if (metadata.deprecated === true) {
        finishJobTask(task, "skipped", ["Deprecated quiz."]);
        await note("Skipped deprecated quiz.");
        continue;
      }
      if (!await resolveContentV2QuizSourcePdf(root, topic, quiz)) {
        finishJobTask(task, "skipped", ["No source PDF."]);
        await note("Skipped because no source PDF was found.");
        continue;
      }
      let topicDestination = destinations.get(topic);
      if (!topicDestination) {
        topicDestination = await groupedTopicDirectory(destinationRoot, topic, contestId);
        destinations.set(topic, topicDestination);
      }
      const destination = path.join(topicDestination, "quizzes", quiz);
      const existing = await fs.access(path.join(destination, "quiz.json")).then(() => true, () => false);
      if (existing && await hasCompleteV3DynamicQuestions(destination)) {
        finishJobTask(task, "skipped", ["Already migrated to content-v3."]);
        await note("Skipped: static questions and compiled dynamic code already exist in v3.");
        continue;
      }
      startJobTask(task);
      await note(existing ? "Using existing v3 quiz to fill missing dynamic code." : "Starting fresh PDF import.");
      await fs.mkdir(path.dirname(destination), { recursive: true });
      if (!copiedTopics.has(topic)) {
        for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
          if (["quizzes", "publish-state.json"].includes(entry.name) || entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
          await fs.cp(path.join(directory, entry.name), path.join(topicDestination, entry.name), {
            recursive: true, force: false, errorOnExist: false,
            filter: async source => !(await fs.lstat(source)).isSymbolicLink(),
          });
        }
        copiedTopics.add(topic);
      }
      if (!existing) await reimportPdfQuiz(root, manifest, job.id, codex, cancelled, {
        start: phase => note(`Starting ${phase}.`),
        update: (message, completed, total) => {
          task.completed = completed;
          task.total = total;
          return note(message);
        },
        done: note,
        activity: message => {
          log(`${key}: ${message}`);
          void persist().catch(error => console.error("Could not persist v3 migration activity", error));
        },
        stop: () => {},
      }, destination);
      if (cancelled()) {
        finishJobTask(task, "cancelled", task.details);
        continue;
      }
      task.completed = undefined;
      task.total = undefined;
      await note("Static phase complete. Starting dynamic generation in batches of up to five questions.");
      const failures = await generateV3DynamicQuestions(destination, codex, cancelled, (message, completed, total) => {
        task.completed = completed;
        task.total = total;
        return note(message);
      }, message => {
        if (cancelled()) return;
        log(`${key}: Dynamic generation · ${message}`);
        void persist().catch(error => console.error("Could not persist v3 dynamic activity", error));
      });
      if (cancelled()) {
        finishJobTask(task, "cancelled", task.details);
        continue;
      }
      if (failures) throw new Error(`Dynamic code is missing for ${failures} questions. Retry to fill the gaps.`);
      finishJobTask(task, "completed", task.details);
      await note(`Saved to ${path.relative(root, destination)}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!cancelled()) failed++;
      finishJobTask(task, cancelled() ? "cancelled" : "failed", [...task.details, message]);
      log(`${key}: ${message}`, "stderr");
      await persist();
    }
  }
  if (failed) throw new Error(`${failed} quizzes failed. See the individual task logs. Successful imports are available in content-v3.`);
}
