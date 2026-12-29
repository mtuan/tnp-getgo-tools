import { promises as fs } from "node:fs";
import { quizReviewed } from "../../content-v3-deploy/domain/deploy-plan.js";
import { assetContentType } from "../../content-v3-deploy/domain/player-payload.js";
import { buildQuizContent, localizedTitle, type LocalCatalog } from "../../content-v3-deploy/main/v3-local-catalog.js";
import type { LocalMarketCatalog, LocalMarketContest, LocalQuizPreview } from "../domain/market-catalog.js";
import { v3OwnAccess } from "../domain/market-v3.js";
import { byQuizTitle, marketQuiz, marketTopic } from "./market-preview-service.js";

type JsonRecord = Record<string, unknown>;
const record = (value: unknown): JsonRecord => value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};

/**
 * Each contest folder of content-v3 as students would find it once published. Only fully reviewed quizzes count (the
 * Quizzes page's rule, which Sync uses too), and a topic without any is left out. Listing flags are ignored, as Sync does.
 */
export function localMarket(catalog: LocalCatalog): LocalMarketCatalog {
  const contests = new Map<string, LocalMarketContest>();
  const quizzes: LocalMarketCatalog["quizzes"] = {};
  const folders = new Map(catalog.folders.map((folder) => [folder.id, folder]));
  for (const quiz of catalog.quizzes) {
    const folder = quiz.folderId ? folders.get(quiz.folderId) : undefined;
    if (!folder) continue;
    const name = folder.path.split("/")[0];
    const contest = contests.get(name) ?? { folder: name, topics: [], quizCount: 0, missingImages: 0 };
    contests.set(name, contest);
    contest.quizCount += 1;
    if (!quizReviewed(quiz)) continue;
    if (quiz.missingAssets.length) contest.missingImages += 1;
    const fields = record(folder.document.fields);
    let topic = contest.topics.find((item) => item.id === folder.id);
    if (!topic) {
      topic = { ...marketTopic(folder.id, { ...fields, title: fields.title ?? folder.title }, record(fields.marketplace), 0), access: v3OwnAccess(folder.document) ?? "free" };
      contest.topics.push(topic);
      quizzes[folder.id] = [];
    }
    topic.quizCount += 1;
    quizzes[folder.id].push({ ...marketQuiz(quiz.id, record(quiz.document.fields), topic.access), access: v3OwnAccess(quiz.document) ?? topic.access });
  }
  for (const list of Object.values(quizzes)) list.sort(byQuizTitle);
  return { contests: [...contests.values()].sort((a, b) => a.folder.localeCompare(b.folder)), quizzes };
}

/** The contests' marketplace preview, from the local quiz files only. It never contacts Firebase or writes a quiz. */
export class LocalMarketService {
  /** Where the last scan found each quiz, so opening one does not scan again. */
  private directories = new Map<string, string>();

  constructor(private readonly scan: () => Promise<LocalCatalog>) {}

  private async read() {
    const catalog = await this.scan();
    this.directories = new Map(catalog.quizzes.map((quiz) => [quiz.id, quiz.directory]));
    return catalog;
  }

  async catalog(): Promise<LocalMarketCatalog> {
    return localMarket(await this.read());
  }

  /** A quiz built as Sync builds it, with its images as data URIs. */
  async preview(quizId: string): Promise<LocalQuizPreview> {
    if (!this.directories.has(quizId)) await this.read();
    const directory = this.directories.get(quizId);
    if (!directory) throw new Error(`“${quizId}” is not in content-v3.`);
    const built = await buildQuizContent(directory, quizId);
    const content = JSON.parse(built.content.toString("utf8")) as { questions: JsonRecord[]; sharedCode?: string };
    const images = Object.fromEntries(await Promise.all(built.assets.map(async (asset) =>
      [asset.name, `data:${assetContentType(asset.extension)};base64,${(await fs.readFile(asset.file)).toString("base64")}`] as const)));
    const manifest = JSON.parse(await fs.readFile(`${directory}/manifest.json`, "utf8").catch(() => fs.readFile(`${directory}/quiz.json`, "utf8"))) as JsonRecord;
    const fields = manifest.fields ? record(manifest.fields) : manifest;
    return {
      title: localizedTitle(fields, quizId), questions: content.questions, images, sharedCode: content.sharedCode ?? "",
      supportedLanguages: Array.isArray(fields.supportedLanguages) ? fields.supportedLanguages as Array<"en" | "vi"> : ["en", "vi"],
    };
  }
}
