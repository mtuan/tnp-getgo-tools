import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { itemStatus, planDeploy } from "../src/features/content-v3-deploy/domain/deploy-plan.js";
import { assetReferences, playerQuestion } from "../src/features/content-v3-deploy/domain/player-payload.js";
import { buildQuizContent, scanContentV3Tree } from "../src/features/content-v3-deploy/main/v3-local-catalog.js";

test("player questions keep only what the app needs", () => {
  const question = playerQuestion({
    id: "q1", order: 1, status: "reviewed", type: "competition-question", marks: 3, text: { en: "Hi" }, answer: { correct: "A" },
    sourceContent: { rawText: "x".repeat(1000) }, staticReviewHistory: [{}], aiFixHistory: [{}], feedback: {},
    dynamic: { compiledJs: "export default 1", quizBuilderApiVersion: 1, questionGeneratorTs: "() => 1" },
  });
  assert.deepEqual(Object.keys(question).sort(), ["answer", "dynamic", "id", "marks", "order", "status", "text", "type"]);
  assert.deepEqual(question.dynamic, { compiledJs: "export default 1", quizBuilderApiVersion: 1 });
  assert.deepEqual(assetReferences({ assets: ["asset:a.png?size=custom"], text: "see asset:b-1.svg." }), ["a.png", "b-1.svg"]);
});

test("item status compares the local hash with the last known Firebase hash", () => {
  assert.equal(itemStatus("a", "a"), "in-sync");
  assert.equal(itemStatus("a", "b"), "changed");
  assert.equal(itemStatus("a", undefined), "new");
  assert.equal(itemStatus(undefined, "b"), "remote-only");
});

test("a deploy writes only what differs, with missing parent folders", () => {
  const folders = [{ id: "ikmc", parentId: null, deployHash: "f1" }, { id: "cadet", parentId: "ikmc", deployHash: "f2" }, { id: "seamo", parentId: null, deployHash: "f3" }];
  const ready = { questionCount: 2, reviewedCount: 2 };
  const quizzes = [{ id: "c2005", folderId: "cadet", deployHash: "q1", ...ready }, { id: "c2006", folderId: "cadet", deployHash: "q2", ...ready },
    { id: "s1", folderId: "seamo", deployHash: "q3", ...ready }, { id: "s2", folderId: "seamo", deployHash: "q4", questionCount: 2, reviewedCount: 1 }];
  const record = { folders: { cadet: "f2", seamo: "f3", gone: "x" }, quizzes: { c2005: "q1", s1: "old", lost: "y" } };
  assert.deepEqual(planDeploy(folders, quizzes, record, { kind: "items", folderIds: [], quizIds: ["c2006"] }),
    { writeFolders: ["ikmc"], writeQuizzes: ["c2006"], removeFolders: [], removeQuizzes: [] });
  assert.deepEqual(planDeploy(folders, quizzes, record, { kind: "folder", folderId: "seamo" }),
    { writeFolders: [], writeQuizzes: ["s1"], removeFolders: [], removeQuizzes: [] });
  assert.deepEqual(planDeploy(folders, quizzes, record, { kind: "all-changes" }),
    { writeFolders: ["ikmc"], writeQuizzes: ["c2006", "s1"], removeFolders: ["gone"], removeQuizzes: ["lost"] });
  // A quiz that is not fully reviewed is never written, not even when listed by itself.
  assert.deepEqual(planDeploy(folders, quizzes, record, { kind: "items", folderIds: [], quizIds: ["s2"] }).writeQuizzes, []);
  // A new folder with no fully reviewed quiz below is not created; one with a reviewed quiz is, with its parents.
  const empty = planDeploy([...folders, { id: "junior", parentId: "ikmc", deployHash: "f9" }], [...quizzes, { id: "j1", folderId: "junior", deployHash: "q9", questionCount: 3, reviewedCount: 0 }],
    record, { kind: "all-changes" });
  assert.equal(empty.writeFolders.includes("junior"), false);
});

test("the local scan reads folders, metadata and quiz content", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "content-v3-"));
  const topic = path.join(root, "IKMC", "ikmc-main-cadet");
  const quiz = path.join(topic, "quizzes", "ikmc-cadet-2005");
  await mkdir(path.join(quiz, "questions"), { recursive: true });
  await mkdir(path.join(quiz, "assets"), { recursive: true });
  await writeFile(path.join(topic, "manifest.json"), JSON.stringify({ schemaVersion: 1, type: "topic", fields: { id: "ikmc-main-cadet", title: { en: "Cadet" } }, configuration: { rounds: ["main"] } }));
  await writeFile(path.join(quiz, "manifest.json"), JSON.stringify({ schemaVersion: 1, type: "quiz", fields: { id: "ikmc-cadet-2005", title: "Cadet 2005" }, configuration: {} }));
  await writeFile(path.join(quiz, "questions", "q10.json"), JSON.stringify({ id: "q10", order: 0, text: "B", assets: ["asset:fig.png"], sourceContent: {} }));
  await writeFile(path.join(quiz, "questions", "q2.json"), JSON.stringify({ id: "q2", order: 0, text: "A asset:none.png" }));
  await writeFile(path.join(quiz, "assets", "fig.png"), "png");
  const catalog = await scanContentV3Tree(root, async (directory, id) => {
    const built = await buildQuizContent(directory, id);
    return { contentHash: built.contentHash, contentBytes: built.content.byteLength, questionCount: built.questionCount, missingAssets: built.missingAssets };
  });
  assert.deepEqual(catalog.folders.map((folder) => [folder.id, folder.parentId, folder.title]), [["ikmc", null, "IKMC"], ["ikmc-main-cadet", "ikmc", "Cadet"]]);
  assert.deepEqual(catalog.quizzes.map((item) => [item.id, item.folderId, item.questionCount, item.missingAssets]), [["ikmc-cadet-2005", "ikmc-main-cadet", 2, ["none.png"]]]);
  const built = await buildQuizContent(quiz, "ikmc-cadet-2005");
  const content = JSON.parse(built.content.toString("utf8"));
  assert.deepEqual(content.questions.map((question: { id: string }) => question.id), ["q2", "q10"]);
  // Small images are embedded in the JSON; larger ones are separate files under the quiz's own Storage folder.
  assert.match(content.assets["fig.png"].dataUri, /^data:image\/png;base64,/);
  await writeFile(path.join(quiz, "assets", "fig.png"), Buffer.alloc(9000));
  const large = JSON.parse((await buildQuizContent(quiz, "ikmc-cadet-2005")).content.toString("utf8"));
  assert.match(large.assets["fig.png"].path, /^getgo-content-v3\/quizzes\/ikmc-cadet-2005\/assets\/fig-[0-9a-f]{8}\.png$/);
});

test("a question ignored when syncing is left out, and does not hold the quiz back", async () => {
  const quiz = path.join(await mkdtemp(path.join(os.tmpdir(), "content-v3-ignored-")), "quiz");
  await mkdir(path.join(quiz, "questions"), { recursive: true });
  const save = (number: number, extra: object) => writeFile(path.join(quiz, "questions", `q${number}.json`), JSON.stringify({
    id: `q${number}`, order: number - 1, type: "competition-question", text: { en: "Hi" }, answer: {}, ...extra }));
  await save(1, { status: "reviewed" });
  await save(2, { status: "draft", assets: ["asset:none.png"] });
  await save(3, { status: "reviewed" });
  const before = await buildQuizContent(quiz, "quiz");
  assert.deepEqual([before.questionCount, before.reviewedCount, before.missingAssets], [3, 2, ["none.png"]]);
  await save(2, { status: "draft", assets: ["asset:none.png"], syncIgnored: true });
  const built = await buildQuizContent(quiz, "quiz");
  assert.deepEqual([built.questionCount, built.reviewedCount, built.missingAssets], [2, 2, []]);
  // The others keep their own order, so question 3 is still question 3.
  assert.deepEqual(JSON.parse(built.content.toString("utf8")).questions.map((question: { id: string; order: number }) => [question.id, question.order]), [["q1", 0], ["q3", 2]]);
});

test("deploy state is tracked in git, one file per top-level folder, newest entry winning", async () => {
  const { execFileSync } = await import("node:child_process");
  const { readFile } = await import("node:fs/promises");
  const { GitDeployState } = await import("../src/features/content-v3-deploy/main/v3-deploy-state-git.js");
  const repository = await mkdtemp(path.join(os.tmpdir(), "deploy-state-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repository, encoding: "utf8" });
  git("init", "--quiet"); git("config", "user.email", "test@example.com"); git("config", "user.name", "Test");
  await writeFile(path.join(repository, "unrelated.txt"), "staged");
  git("add", "unrelated.txt");
  const state = new GitDeployState(repository);
  const entry = (id: string, hash: string, deployedAt: string) => ({ kind: "quiz" as const, id, hash, deployedAt, deployedFrom: "test" });
  const note = await state.record("development", new Map([
    ["IKMC/cadet/quizzes/c2005", entry("c2005", "a", "2026-12-15T10:00:00Z")],
    ["SEAMO/paper-a/quizzes/s1", entry("s1", "b", "2026-12-15T10:00:00Z")],
  ]), "Deploy Content V3 to Dev");
  assert.equal(note, "Deploy state was committed, but this branch has no upstream to push to.");
  const ikmc = JSON.parse(await readFile(path.join(repository, "configs/deploys/getgo-dev/deploy-state/content-v3/IKMC.json"), "utf8"));
  assert.deepEqual(Object.keys(ikmc), ["IKMC/cadet/quizzes/c2005"]);
  // Only the deploy state was committed; the other staged file stays staged.
  assert.deepEqual(git("show", "--name-only", "--format=", "HEAD").trim().split("\n").sort(), [
    "configs/deploys/getgo-dev/deploy-state/content-v3/IKMC.json",
    "configs/deploys/getgo-dev/deploy-state/content-v3/SEAMO.json",
  ]);
  assert.match(git("status", "--porcelain"), /^A  unrelated\.txt/m);
  // A quiz moved to another folder and synced again counts once, with its last sync; its old path is cleaned up.
  const files = "configs/deploys/getgo-dev/deploy-state/content-v3";
  await writeFile(path.join(repository, files, "IKMC.json"), JSON.stringify({
    "IKMC/Main Round/cadet/quizzes/c2005": entry("c2005", "b", "2026-12-29T10:00:00Z"),
    "IKMC/cadet/quizzes/c2005": entry("c2005", "a", "2026-12-15T10:00:00Z"),
  }));
  await writeFile(path.join(repository, files, "OLD.json"), JSON.stringify({ "OLD/quizzes/c2005": entry("c2005", "old", "2026-12-14T10:00:00Z") }));
  const moved = await state.read("development");
  assert.deepEqual([...moved].filter(([, item]) => item.id === "c2005").map(([key, item]) => [key, item.hash]), [["IKMC/Main Round/cadet/quizzes/c2005", "b"]]);
  await state.record("development", new Map(), "Clean up");
  assert.deepEqual(Object.keys(JSON.parse(await readFile(path.join(repository, files, "IKMC.json"), "utf8"))), ["IKMC/Main Round/cadet/quizzes/c2005"]);
  await assert.rejects(readFile(path.join(repository, files, "OLD.json")));
  await state.record("development", new Map([["IKMC/Main Round/cadet/quizzes/c2005", null]]), "Remove");
  assert.deepEqual([...(await state.read("development")).keys()], ["SEAMO/paper-a/quizzes/s1"]);
});

test("deploy rows are keyed like the Quizzes page's folder table, with counts rolled up from below", async () => {
  const { deployTree, deployRowsByPath } = await import("../src/features/content-v3-deploy/domain/deploy-tree.js");
  const folder = (id: string, parentId: string | null, path: string, status = "in-sync") => ({ kind: "folder" as const, id, parentId, path, title: id, status: status as "in-sync", drift: false });
  const quiz = (id: string, folderId: string, path: string, status = "in-sync") => ({ kind: "quiz" as const, id, folderId, path, title: id, questionCount: 1, reviewedCount: 1, contentBytes: 1, missingAssets: [], status: status as "in-sync", drift: false });
  const rows = deployRowsByPath(deployTree({
    folders: [folder("ikmc", null, "IKMC"), folder("cadet", "ikmc", "IKMC/cadet"), folder("misc", null, "topics/misc")],
    quizzes: [quiz("c1", "cadet", "IKMC/cadet/quizzes/c1", "changed"), quiz("c2", "cadet", "IKMC/cadet/quizzes/c2")],
  }));
  const ikmc = rows.get("folder:IKMC");
  assert.deepEqual(ikmc?.kind === "folder" ? [ikmc.pending, ikmc.quizCount] : null, [1, 2]);
  assert.equal(rows.get("quiz:IKMC/cadet/c1")?.status, "changed");
  assert.equal(rows.get("folder:misc")?.id, "misc");
});

test("the content cache rebuilds a quiz only when its questions, assets or shared code change", async () => {
  const { utimes } = await import("node:fs/promises");
  const { QuizContentCache } = await import("../src/features/content-v3-deploy/main/v3-quiz-content-cache.js");
  const root = await mkdtemp(path.join(os.tmpdir(), "content-v3-cache-"));
  const quiz = path.join(root, "content", "quiz");
  await mkdir(path.join(quiz, "questions"), { recursive: true });
  const manifest = (fields: object) => writeFile(path.join(quiz, "manifest.json"), JSON.stringify({ schemaVersion: 1, type: "quiz", fields: { id: "quiz", ...fields }, configuration: {} }));
  const question = path.join(quiz, "questions", "q1.json");
  await manifest({ title: "A" });
  await writeFile(question, JSON.stringify({ id: "q1", order: 0, text: "A" }));
  const cache = new QuizContentCache(path.join(root, "cache.json"));
  const scan = async (from = cache) => {
    let summary: unknown;
    const catalog = await scanContentV3Tree(path.join(root, "content"), async (directory, id, sharedCode) => {
      const result = await from.summary(directory, id, sharedCode);
      summary = result;
      return result;
    });
    return { summary, quiz: catalog.quizzes[0] };
  };
  const first = await scan();
  // A new title changes the catalog entry, but the content is not built again.
  await manifest({ title: "B" });
  const renamed = await scan();
  assert.equal(renamed.summary, first.summary);
  assert.notEqual(renamed.quiz.deployHash, first.quiz.deployHash);
  await manifest({ title: "B", sharedCode: "const a = 1;" });
  const shared = await scan();
  assert.notEqual(shared.quiz.contentHash, first.quiz.contentHash);
  await writeFile(question, JSON.stringify({ id: "q1", order: 0, text: "Changed" }));
  await utimes(question, new Date(), new Date(Date.now() + 5000));
  const edited = await scan();
  assert.notEqual(edited.quiz.contentHash, shared.quiz.contentHash);
  // The saved cache answers after a restart too.
  await cache.save();
  const restarted = await scan(new QuizContentCache(path.join(root, "cache.json")));
  assert.deepEqual(restarted.summary, edited.summary);
});

test("a large PNG gets a smaller WebP copy, the original stays, and the quiz is told apart from changed questions", async () => {
  const { default: sharp } = await import("sharp");
  const { WebpImages } = await import("../src/features/content-v3-deploy/main/v3-webp-images.js");
  const root = await mkdtemp(path.join(os.tmpdir(), "content-v3-webp-"));
  const quiz = path.join(root, "quiz");
  await mkdir(path.join(quiz, "questions"), { recursive: true });
  await mkdir(path.join(quiz, "assets"), { recursive: true });
  await writeFile(path.join(quiz, "questions", "q1.json"), JSON.stringify({ id: "q1", order: 0, assets: ["asset:fig.png", "asset:bad.png"] }));
  const drawing = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1000"><circle cx="900" cy="500" r="400" fill="none" stroke="black" stroke-width="3"/></svg>`);
  await writeFile(path.join(quiz, "assets", "fig.png"), await sharp(drawing).png({ compressionLevel: 1 }).toBuffer());
  await writeFile(path.join(quiz, "assets", "bad.png"), Buffer.alloc(9000));
  const plain = await buildQuizContent(quiz, "quiz");
  const built = await buildQuizContent(quiz, "quiz", new WebpImages(path.join(root, "webp")));
  const { assets } = JSON.parse(built.content.toString("utf8"));
  assert.match(assets["fig.png"].path, /\/fig-[0-9a-f]{8}\.png$/);
  assert.match(assets["fig.png"].webpPath, /\/fig-[0-9a-f]{8}-w1\.webp$/);
  assert.equal(assets["bad.png"].webpPath, undefined);
  assert.equal(built.earlierHashes[0], plain.contentHash);
  assert.notEqual(built.contentHash, plain.contentHash);
  const copy = built.assets.find((asset) => asset.name === "fig.png")!;
  assert.ok(copy.webp!.bytes < copy.bytes);
  const shown = await sharp(copy.webp!.file).metadata();
  assert.deepEqual([shown.format, shown.width, shown.height, shown.hasAlpha], ["webp", 1600, 800, true]);
  // A second build uses the stored conversion and gives the same content.
  assert.equal((await buildQuizContent(quiz, "quiz", new WebpImages(path.join(root, "webp")))).contentHash, built.contentHash);
});

test("each folder gets its number of visible quizzes, and only changed counts are written", async () => {
  const { updateQuizCounts } = await import("../src/features/content-v3-deploy/main/v3-remote-catalog.js");
  const counts: Record<string, number> = { cadet: 3, junior: 0, seamo: 5 };
  const folder = (id: string, quizCount?: number) => ({ name: `projects/p/databases/(default)/documents/getgo-content-v3/catalog/folders/${id}`, ...(quizCount === undefined ? {} : { fields: { quizCount: { integerValue: String(quizCount) } } }) });
  const commits: Array<{ writes: Array<Record<string, any>> }> = [];
  const client = {
    target: async () => ({ projectId: "p", bucket: "b" }),
    firestore: async (address: string, init?: RequestInit) => {
      if (address === ":commit") { commits.push(JSON.parse(String(init!.body))); return Response.json({}); }
      if (!address.endsWith(":runAggregationQuery")) return Response.json({ documents: [folder("cadet"), folder("junior"), folder("seamo", 5)] });
      const { filters } = JSON.parse(String(init!.body)).structuredAggregationQuery.structuredQuery.where.compositeFilter;
      assert.deepEqual(filters[1].fieldFilter.value, { booleanValue: false });
      return Response.json([{ result: { aggregateFields: { count: { integerValue: String(counts[filters[0].fieldFilter.value.stringValue]) } } } }]);
    },
  } as unknown as Parameters<typeof updateQuizCounts>[0];
  assert.equal(await updateQuizCounts(client), 2);
  assert.deepEqual(commits[0].writes.map((write) => [write.update.name.split("/").at(-1), write.update.fields, write.updateMask.fieldPaths]).sort(), [
    ["cadet", { quizCount: { integerValue: "3" } }, ["quizCount"]],
    ["junior", { quizCount: { integerValue: "0" } }, ["quizCount"]],
  ]);
});

test("small WebP copies are embedded, smallest first up to the extra limit, with their originals as files", async () => {
  const { default: sharp } = await import("sharp");
  const { WebpImages } = await import("../src/features/content-v3-deploy/main/v3-webp-images.js");
  const root = await mkdtemp(path.join(os.tmpdir(), "content-v3-inline-webp-"));
  const quiz = path.join(root, "quiz");
  await mkdir(path.join(quiz, "questions"), { recursive: true });
  await mkdir(path.join(quiz, "assets"), { recursive: true });
  // Noise, so the size of each picture follows its number of pixels.
  let seed = 1;
  const noise = (side: number) => sharp(Buffer.from(Array.from({ length: side * side }, () => (seed = (seed * 16807) % 2147483647) % 256)), { raw: { width: side, height: side, channels: 1 } })
    .png({ compressionLevel: 0 }).toBuffer();
  const names = ["small.png", ...Array.from({ length: 12 }, (_, index) => `n${index}.png`)];
  await writeFile(path.join(quiz, "assets", "small.png"), await sharp({ create: { width: 40, height: 40, channels: 3, background: "red" } }).png({ compressionLevel: 0 }).toBuffer());
  for (const name of names.slice(1)) await writeFile(path.join(quiz, "assets", name), Buffer.concat([await noise(75), Buffer.alloc(6000)]));
  await writeFile(path.join(quiz, "questions", "q1.json"), JSON.stringify({ id: "q1", order: 0, assets: names.map((name) => `asset:${name}`) }));
  const built = await buildQuizContent(quiz, "quiz", new WebpImages(path.join(root, "webp")));
  const assets = JSON.parse(built.content.toString("utf8")).assets as Record<string, { path?: string; dataUri?: string; webpPath?: string; webpDataUri?: string }>;
  assert.ok(Object.values(assets).every((asset) => asset.path && !asset.dataUri));
  assert.match(assets["small.png"].webpDataUri!, /^data:image\/webp;base64,/);
  const large = names.slice(1).map((name) => ({ ...assets[name], bytes: built.assets.find((asset) => asset.name === name)!.webp!.bytes }));
  const embedded = large.filter((asset) => asset.webpDataUri);
  assert.ok(embedded.length > 0 && embedded.length < large.length);
  assert.ok(embedded.reduce((sum, asset) => sum + asset.bytes, 0) <= 60 * 1024);
  assert.ok(large.filter((asset) => !asset.webpDataUri).every((asset) => asset.webpPath));
});
