import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { formatImageAssetReference, imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import { competitionQuestionV2Schema, type CompetitionQuestionV2 } from "../../topics/domain/content-v2.js";
import { pdfArtworkDisplaySize, scannedPageWidths } from "../../topics/domain/pdf-display-geometry.js";
import { createExtraction, extractionWatermarkNotes, renderSourceFigures, resolveQuizSourcePdfPath } from "../../topics/main/pdf-source-extraction.js";
import { readSourceAssetRegistry, type RegisteredSourceAsset } from "../../topics/main/source-asset-registry.js";
import { contentQuizManifestPath, invalidateQuizPublished, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question } from "../../topics/repository/content-v2-repository.js";
import { backupQuizNormalization } from "../../topics/repository/content-v3-normalization-backup.js";
import { groupedContentV3TopicId, withGroupedContentV3 } from "../../topics/repository/content-source.js";
import { contentValuesEqual } from "../../quiz-editor/domain/question-comparison.js";

interface ArtworkElement {
  id: string;
  page: number;
  type: string;
  text?: string;
  asset?: string;
  sha256?: string;
  bbox?: number[];
  role?: string;
  width?: number;
  height?: number;
  derivedFrom?: string[];
}
type Document = { source: { sha256: string }; pages: Array<{ number: number; width?: number; elements: ArtworkElement[] }> };
type Artwork = { reference: string; bytes: Buffer; entry: RegisteredSourceAsset };
type Plan = { bytes: Buffer; question: CompetitionQuestionV2 };
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const readJson = async <T>(file: string): Promise<T> => JSON.parse(await fs.readFile(file, "utf8"));
function readOptional(file: string) {
  return fs.readFile(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
}
const byId = (document: Document) => new Map(document.pages.flatMap(page => page.elements.map(element => [element.id, element] as const)));
const isArtwork = (item: ArtworkElement) =>
  item.type === "image" && item.asset && item.sha256 && !["scanned-page", "bitmap-fragment"].includes(item.role ?? "");
const assetPattern = /asset:[^\s()"'<>\\\]]+/gu;

function artworkReferences(question: CompetitionQuestionV2) {
  return new Set(JSON.stringify([question.text, question.assets, question.answer, question.explanation])
    .match(assetPattern)?.map(imageAssetPath) ?? []);
}

function samePlacement(a: ArtworkElement, b: ArtworkElement) {
  return a.page === b.page && a.bbox?.length === 4 && b.bbox?.length === 4
    && a.bbox.every((value, index) => Math.abs(value - b.bbox![index]) <= 0.5);
}

async function extractMappedArtwork(root: string, pdf: string, directory: string, original: Document, extracted: Document, reuseExtraction: boolean) {
  const current = byId(extracted);
  const originalElements = byId(original);
  const candidates = [...current.values()].filter(isArtwork);
  const widths = scannedPageWidths(original.pages);
  const result = new Map<string, Artwork>();
  const pending: ArtworkElement[] = [];
  const save = async (old: ArtworkElement, fresh: ArtworkElement) => {
    const asset = fresh.asset;
    if (!asset || path.dirname(asset) !== "assets") return;
    const dimensions = pdfArtworkDisplaySize(fresh.bbox, widths.get(old.page));
    if (!dimensions || !fresh.width || !fresh.height) return;
    const bytes = await readOptional(path.join(directory, asset));
    if (!bytes) {
      if (reuseExtraction) return;
      throw new Error(`Extracted artwork ${fresh.id} is missing.`);
    }
    const hash = sha256(bytes);
    if (hash !== fresh.sha256) throw new Error(`Extracted artwork ${fresh.id} did not match its source hash.`);
    const filename = hash === old.sha256 ? path.basename(old.asset!) :
      `page-${String(old.page).padStart(3, "0")}-artwork-${hash.slice(0, 20)}${path.extname(asset)}`;
    result.set(old.id, {
      bytes, reference: formatImageAssetReference({ path: filename, ...dimensions, customSize: true }),
      entry: { id: `reextract-${old.id}-${hash.slice(0, 12)}`, page: old.page, asset: `assets/${filename}`,
        width: fresh.width, height: fresh.height, displayWidth: dimensions.width, displayHeight: dimensions.height,
        sha256: hash, sourceElementIds: [old.id, ...(old.derivedFrom ?? [])] },
    });
  };
  for (const old of [...originalElements.values()].filter(isArtwork)) {
    if (reuseExtraction) {
      await save(old, old);
      continue;
    }
    const exact = candidates.find(item => item.sha256 === old.sha256 && samePlacement(old, item));
    const sameId = current.get(old.id);
    // An unchanged identifier alone is insufficient because PDF draw order may have changed.
    const verified = exact ?? (sameId && isArtwork(sameId) && samePlacement(old, sameId)
      && !old.derivedFrom?.length ? sameId : undefined);
    if (verified) await save(old, verified);
    else if (old.derivedFrom?.length && old.derivedFrom.every(id => {
      const before = originalElements.get(id), after = current.get(id);
      return before && after && before.type === after.type && samePlacement(before, after);
    })) pending.push(old);
  }
  if (pending.length) {
    const filename = path.join(directory, "reextract-groups.json");
    await fs.writeFile(filename, JSON.stringify(pending.map(element => element.derivedFrom)));
    const rendered = await renderSourceFigures(root, pdf, directory, filename);
    const updated = byId(await readJson<Document>(path.join(directory, "document.json")));
    for (const old of pending) {
      const group = rendered.find(item => item.anchor === old.derivedFrom![0]
        && old.derivedFrom!.every(id => item.element?.derivedFrom.includes(id)));
      const image = group?.element && updated.get(group.element.id);
      if (image && samePlacement(old, image)) await save(old, image);
    }
  }
  return result;
}

function replaceReferences<T>(value: T, replacements: Map<string, Artwork>): T {
  if (typeof value === "string") return value.replace(assetPattern, reference =>
    replacements.get(imageAssetPath(reference))?.reference ?? reference) as T;
  if (Array.isArray(value)) return value.map(item => replaceReferences(item, replacements)) as T;
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceReferences(item, replacements)])) as T;
  return value;
}

function restoreInlineFigure(
  prompt: string | string[], image: ArtworkElement, reference: string, source: Iterable<ArtworkElement>,
) {
  if (typeof prompt !== "string" || image.bbox?.length !== 4) return undefined;
  const [left, top, right, bottom] = image.bbox;
  const line = [...source].filter(item => item.page === image.page && item.type === "text"
    && item.bbox?.length === 4 && item.bbox[1] < bottom && item.bbox[3] > top);
  const before = line.filter(item => Math.abs(item.bbox![2] - left) <= 4);
  const after = line.filter(item => Math.abs(item.bbox![0] - right) <= 4);
  if (before.length !== 1 || after.length !== 1) return undefined;
  const anchor = before[0].text?.trim().replace(/^(?:Q\s*)?\d+[.)]\s*/iu, "").replace(/\s+/gu, " ");
  if (!anchor || prompt.split(anchor).length !== 2) return undefined;
  const start = prompt.indexOf(anchor) + anchor.length;
  const tail = prompt.slice(start).trimStart();
  const expected = after[0].text?.trim().slice(0, 12).trim();
  if (!expected || !tail.startsWith(expected)) return undefined;
  const gap = /^[.,;:!?]/u.test(tail) ? "" : " ";
  return `${prompt.slice(0, start)} ![Figure](${reference})${gap}${tail}`;
}

function planQuestionArtwork(question: CompetitionQuestionV2, original: Map<string, ArtworkElement>, fresh: Map<string, Artwork>,
  registrations: RegisteredSourceAsset[], use: (image: Artwork) => void) {
  const mapped = new Set(question.sourceContent?.elements.map(item => item.id));
  const known = new Map<string, string>();
  for (const item of original.values()) {
    if (!item.asset) continue;
    const filename = path.basename(item.asset);
    if (!known.has(filename) || mapped.has(item.id)) known.set(filename, item.id);
  }
  for (const entry of registrations) {
    const id = entry.sourceElementIds.find(sourceId => fresh.has(sourceId));
    if (id) known.set(path.basename(entry.asset), id);
  }
  const replacements = new Map<string, Artwork>();
  const used = new Set<string>();
  const unresolved: string[] = [];
  for (const filename of artworkReferences(question)) {
    const id = known.get(filename);
    const image = id && fresh.get(id);
    if (!image) {
      unresolved.push(filename);
      continue;
    }
    replacements.set(filename, image);
    used.add(id);
    use(image);
  }
  const next = {
    ...question, text: replaceReferences(question.text, replacements), assets: replaceReferences(question.assets, replacements),
    answer: replaceReferences(question.answer, replacements), explanation: replaceReferences(question.explanation, replacements),
  };
  const note = question.feedback?.note ?? "";
  const missingChoices = new Map([...note.matchAll(/Choice ([A-Z]) needs image ([\w-]+)\./gu)].map(match => [match[2], match[1]]));
  const inline = new Set([...note.matchAll(/Question text needs image ([\w-]+)\./gu)].map(match => match[1]));
  const covered = new Set([...mapped].flatMap(id => original.get(id)?.derivedFrom ?? []));
  const choiceMap = next.answer.choices as Record<string, unknown> | undefined;
  const positionedChoices = new Set(missingChoices.values());
  const hasUnlocatedChoices = Object.entries(choiceMap ?? {}).some(([letter, value]) => value === "" && !positionedChoices.has(letter));
  for (const id of mapped) {
    const element = original.get(id);
    if (!element || !isArtwork(element) || used.has(id) || covered.has(id)) continue;
    const image = fresh.get(id);
    const choice = missingChoices.get(id);
    if (!image || (hasUnlocatedChoices && !choice && !inline.has(id))) {
      unresolved.push(id);
      continue;
    }
    if (inline.has(id)) {
      const en = restoreInlineFigure(next.text.en, element, image.reference,
        [...mapped].flatMap(sourceId => original.get(sourceId) ?? []));
      if (!en) { unresolved.push(id); continue; }
      next.text = { ...next.text, en };
      // Keep the figure available in Vietnamese without guessing a position in a translation.
      if (next.text.vi && !next.assets.includes(image.reference)) next.assets.push(image.reference);
    } else if (choice) {
      const choices = next.answer.choices as Record<string, unknown> | undefined;
      if (choices?.[choice] !== "") { unresolved.push(id); continue; }
      next.answer = { ...next.answer, type: "image_choice", choices: { ...choices, [choice]: image.reference } };
    } else if (!next.assets.includes(image.reference)) next.assets.push(image.reference);
    use(image);
  }
  return { next, unresolved };
}

export async function reextractQuizArtwork(
  repository: string, topicLocator: string, quizId: string, checkedManifest: string,
  skip: ReadonlySet<string>, cancelled: () => boolean, log: (message: string) => Promise<void>, mode: "remap" | "reextract" = "reextract",
) {
  return withGroupedContentV3(repository, async () => {
    const topicId = groupedContentV3TopicId(topicLocator);
    if (!topicId) throw new Error("The quiz topic could not be found.");
    const manifest = contentQuizManifestPath(repository, topicId, quizId);
    if (manifest !== checkedManifest) throw new Error("The quiz path does not match its route.");
    const pdf = await resolveQuizSourcePdfPath(repository, manifest);
    const directory = path.dirname(manifest);
    const sourceDirectory = path.join(directory, "source-extract");
    const staging = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-quiz-artwork-"));
    const ready = () => { if (cancelled()) throw new Error("Image re-extraction cancelled."); };
    try {
      const sourceHash = sha256(await fs.readFile(pdf));
      const reuseExtraction = mode === "remap";
      const extraction = reuseExtraction ? sourceDirectory : path.join(staging, "source-extract");
      const stagedPdf = path.join(staging, "source.pdf");
      if (!reuseExtraction) {
        await fs.copyFile(pdf, stagedPdf);
        await log("Extracting the entire source PDF.");
        await createExtraction(repository, stagedPdf, extraction);
        for (const note of await extractionWatermarkNotes(extraction)) await log(note);
      } else {
        await log("Checking question and choice images against the existing source extraction.");
      }
      ready();
      const fresh = await readJson<Document>(path.join(extraction, "document.json"));
      const original = reuseExtraction ? fresh : await readJson<Document>(path.join(sourceDirectory, "document.json"))
        .catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return fresh; throw error; });
      if (fresh.source.sha256 !== sourceHash || original.source.sha256 !== sourceHash)
        throw new Error("The source PDF does not match the recorded question artwork.");
      const artwork = await extractMappedArtwork(repository, stagedPdf, extraction, original, fresh, reuseExtraction);
      await log(`Verified ${artwork.size} source images. Checking question placements.`);
      const registrations = await readSourceAssetRegistry(sourceDirectory);
      const inventory = new Map<string, Buffer | null>();
      const outputs = new Map<string, Buffer>();
      const plans: Plan[] = [];
      const questionDirectory = path.join(directory, "questions");
      const registry = new Map(registrations.map(entry => [entry.id, entry]));
      const originalElements = byId(original);
      const unresolved = [];
      for (const name of (await fs.readdir(questionDirectory)).filter(file => /^q[\w-]+\.json$/u.test(file)).sort()) {
        ready();
        const file = path.join(questionDirectory, name);
        const bytes = await fs.readFile(file);
        const question = competitionQuestionV2Schema.parse(JSON.parse(bytes.toString("utf8")));
        if (skip.has(question.id)) { unresolved.push(question.id); continue; }
        const used = new Map<string, Artwork>();
        const { next, unresolved: gaps } = planQuestionArtwork(question, originalElements, artwork, registrations,
          item => used.set(item.entry.asset, item));
        if (gaps.length) {
          unresolved.push(question.id);
          await log(`Review ${question.id}: no verified placement or fresh source for ${gaps.join(", ")}.`);
        }
        let changedBytes = false;
        for (const image of used.values()) {
          const destination = path.join(directory, image.entry.asset);
          const current = await readOptional(destination);
          if (!current?.equals(image.bytes)) {
            changedBytes = true;
            inventory.set(destination, current);
            outputs.set(destination, image.bytes);
          }
          const sourceAsset = path.join(sourceDirectory, image.entry.asset);
          const prior = await readOptional(sourceAsset);
          if (!prior?.equals(image.bytes)) {
            inventory.set(sourceAsset, prior);
            outputs.set(sourceAsset, image.bytes);
          }
          if (!prior?.equals(image.bytes) || !originalElements.get(image.entry.sourceElementIds[0])?.asset?.endsWith(path.basename(image.entry.asset)))
            registry.set(image.entry.id, image.entry);
        }
        if (changedBytes || !contentValuesEqual(question, next)) {
          if (!gaps.length && next.feedback?.issues.includes("missing-image")) {
            const issues = next.feedback.issues.filter(issue => issue !== "missing-image");
            next.feedback = issues.length ? { ...next.feedback, issues } : undefined;
          }
          const result: CompetitionQuestionV2 = { ...next,
            status: question.status === "reviewed" ? "pending" : question.status,
            reviewStages: { static: false, dynamic: question.reviewStages?.dynamic ?? question.status === "reviewed" },
          };
          inventory.set(file, bytes);
          plans.push({ bytes, question: result });
        }
      }
      if (!plans.length && !outputs.size) {
        if (!artwork.size) await log("No source artwork could be matched to the quiz extraction.");
        return { changed: 0, unresolved };
      }
      const registryPath = path.join(sourceDirectory, "derived-assets.json");
      const registryBytes = Buffer.from(JSON.stringify([...registry.values()], null, 2) + "\n");
      const previousRegistry = await readOptional(registryPath);
      if (!previousRegistry?.equals(registryBytes)) {
        inventory.set(registryPath, previousRegistry);
        outputs.set(registryPath, registryBytes);
      }
      inventory.set(manifest, await fs.readFile(manifest));
      const publishState = path.join(directory, "publish-state.json");
      inventory.set(publishState, await readOptional(publishState));
      const backup = await backupQuizNormalization(path.join(repository, ".repair-backups"), directory, inventory);
      await log(`Verified pre-write backup: ${backup}.`);
      ready();
      if (sha256(await fs.readFile(pdf)) !== sourceHash) throw new Error("The source PDF changed during re-extraction.");
      for (const [file, bytes] of inventory) {
        const onDisk = await readOptional(file);
        if (bytes ? !onDisk?.equals(bytes) : onDisk !== null) throw new Error(`Changed during re-extraction: ${path.basename(file)}.`);
      }
      const [topic, quiz] = await Promise.all([loadContentV2Topic(repository, topicId), loadContentV2Quiz(repository, topicId, quizId)]);
      if (plans.length) await invalidateQuizPublished(manifest);
      // Finish the short write phase once it starts so a stopped job cannot leave dangling references.
      for (const [file, bytes] of outputs) {
        await fs.mkdir(path.dirname(file), { recursive: true });
        const temporary = `${file}.reextract-${process.pid}.tmp`;
        await fs.writeFile(temporary, bytes, { flag: "wx" });
        await fs.rename(temporary, file);
      }
      for (const plan of plans)
        await saveContentV2Question(repository, topic, quiz, plan.question, plan.bytes);
      return { changed: plans.length, unresolved };
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
  });
}
