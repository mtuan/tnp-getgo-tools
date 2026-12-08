import { promises as fs } from "node:fs";
import path from "node:path";
import type { PdfSourceBundleSummary } from "../domain/pdf-source-bundle.js";
import { detectPdfBundleSections, selectPdfBundleSection } from "../../ai/domain/pdf-bundle-sections.js";
import { withGroupedContentV3, groupedContentTopics, groupedContentV3Folders } from "../repository/content-source.js";
import { folderManifest } from "../domain/content-v3-folder-manifest.js";

const readJson = async (file: string) => JSON.parse(await fs.readFile(file, "utf8")) as Record<string, any>;
const topicIds = {
  nipper: "ikmc-main-pre-ecolier", minor: "ikmc-main-ecolier", benjamin: "ikmc-main-benjamin",
  cadet: "ikmc-main-cadet", junior: "ikmc-main-junior", student: "ikmc-main-student",
} as const;

function resolveBundleFiles(root: string, manifestPath: unknown) {
  if (typeof manifestPath !== "string" || !path.isAbsolute(manifestPath) || !["quiz.json", "manifest.json"].includes(path.basename(manifestPath)))
    throw new Error("Invalid quiz path.");
  const relative = path.relative(path.resolve(root, "content-v3"), manifestPath);
  if (relative.startsWith("..") || path.isAbsolute(relative))
    throw new Error("Quiz is outside the selected V3 repository.");
  return { manifestPath, sourcePdfPath: path.join(path.dirname(manifestPath), "source.pdf") };
}

export async function loadPdfSourceBundle(root: string, manifestPath: unknown): Promise<PdfSourceBundleSummary> {
  const files = resolveBundleFiles(root, manifestPath);
  const quizDirectory = path.dirname(files.sourcePdfPath);
  const provenance = await readJson(path.join(quizDirectory, "source-bundle.json")).catch(() => null);
  const canonical = typeof provenance?.canonicalSource === "string" ? path.resolve(root, provenance.canonicalSource) : files.sourcePdfPath;
  const relativeCanonical = path.relative(root, canonical);
  if (relativeCanonical.startsWith("..") || path.isAbsolute(relativeCanonical)) throw new Error("The canonical bundle PDF is outside the repository.");
  const sourcePdfPath = canonical;
  await fs.access(sourcePdfPath).catch(() => { throw new Error("This quiz does not have a source PDF."); });
  const extractionDirectory = canonical === files.sourcePdfPath ? path.join(quizDirectory, "source-extract") : path.join(path.dirname(canonical), "source-extract");
  const [document, currentQuiz] = await Promise.all([
    readJson(path.join(extractionDirectory, "document.json")),
    readJson(files.manifestPath).then(value => value.type === "quiz" ? value.fields : value),
  ]);
  const sourceSha256 = String(document.source?.sha256 ?? "");
  const sections = detectPdfBundleSections(Array.isArray(document.pages) ? document.pages : []);
  if (!sections.length) throw new Error("No competition sections were detected in this source PDF.");

  return withGroupedContentV3(root, async () => {
    const topics = groupedContentTopics() ?? new Map<string, string>();
    const topicBySection = new Map(sections.map(section => [section.id,
      topics.has(topicIds[section.id]) ? topicIds[section.id] : undefined]));
    const links = new Map<string, { topicId: string; quizId: string; title: string }>();
    for (const [key, node] of groupedContentV3Folders()?.quizzes ?? []) {
        const [topicId] = key.split("/");
        const directory = node.directory;
        try {
          const [candidate, candidateDocument, candidateBundle] = await Promise.all([
            Promise.resolve(node.fields),
            readJson(path.join(directory, "source-extract", "document.json")),
            readJson(path.join(directory, "source-bundle.json")).catch(() => null),
          ]);
          if (candidateDocument.source?.sha256 !== sourceSha256 && candidateBundle?.originalSha256 !== sourceSha256) continue;
          const section = selectPdfBundleSection(sections, topicId, String(candidate.grade ?? ""));
          if (section) links.set(section.id, { topicId, quizId: String(candidate.id), title: String(candidate.title ?? candidate.id) });
        } catch { /* A quiz without this source bundle is unrelated. */ }
    }
    const currentSection = selectPdfBundleSection(sections, String(currentQuiz.topicId ?? ""), String(currentQuiz.grade ?? ""));
    return {
      fileName: path.basename(sourcePdfPath), sourcePdfPath, sourceSha256,
      pageCount: Number(document.summary?.pages ?? document.pages?.length ?? 0),
      sections: sections.map(section => {
        const linked = links.get(section.id);
        const targetTopicId = topicBySection.get(section.id);
        return {
          id: section.id, label: section.label, grades: section.grades, pages: section.pages,
          questionCount: section.questionNumbers.length, targetTopicId,
          suggestedTopicId: topicIds[section.id],
          ...(linked ? {
            linkedQuizId: linked.quizId, linkedQuizTitle: linked.title,
            linkedQuizRoute: `/v2/topics/content-v3/${linked.topicId}/quizzes/${linked.quizId}?tab=source`,
          } : {}),
          current: currentSection?.id === section.id,
        };
      }),
    };
  });
}

export async function ensurePdfSourceBundleTopic(root: string, manifestPath: unknown, sectionId: unknown) {
  const files = resolveBundleFiles(root, manifestPath);
  if (typeof sectionId !== "string" || !(sectionId in topicIds)) throw new Error("Invalid PDF section.");
  const id = sectionId as keyof typeof topicIds;
  const topicId = topicIds[id];
  return withGroupedContentV3(root, async () => {
  const quizNode = groupedContentV3Folders()?.quizzes.size
    ? [...groupedContentV3Folders()!.quizzes.values()].find(node => node.manifestPath === files.manifestPath)
    : undefined;
  const topicDirectory = quizNode ? groupedContentV3Folders()?.topics.get(quizNode.parentTopicId ?? "")?.directory : undefined;
  if (!topicDirectory) throw new Error("The quiz topic folder could not be resolved.");
  const familyDirectory = path.dirname(topicDirectory);
  const destination = path.join(familyDirectory, topicId);
  if (groupedContentV3Folders()?.topics.has(topicId)) return { topicId };
  const sourceNode = groupedContentV3Folders()?.topics.get(quizNode?.parentTopicId ?? "");
  const source = sourceNode?.fields ?? {};
  const sections = detectPdfBundleSections((await readJson(path.join(path.dirname(files.manifestPath), "source-extract", "document.json"))).pages ?? []);
  const section = sections.find(item => item.id === id);
  if (!section) throw new Error("The selected section was not detected in this PDF.");
  const marketplace: Record<string, unknown> = { ...(source.marketplace ?? {}), state: "unlisted", listed: false, featured: false, preview: false };
  delete marketplace.publishedHash;
  delete marketplace.publishedAt;
  const topic: Record<string, unknown> = {
    ...source, id: topicId, status: "draft", order: (await fs.readdir(familyDirectory, { withFileTypes: true })).filter(item => item.isDirectory()).length,
    title: { en: `IKMC - Main Round - ${section.label}`, vi: `IKMC - Vòng chính - ${section.label}` },
    grades: section.grades, gradeGroups: [{ id: `grade-${section.grades[0]}`, title: { en: section.label, vi: section.label }, grades: section.grades }],
    marketplace,
  };
  delete topic.publishedHash;
  delete topic.publishedAt;
  await fs.mkdir(destination, { recursive: false });
  try {
    const legacy = sourceNode?.legacy === true;
    if (legacy) await fs.mkdir(path.join(destination, "quizzes"));
    await fs.writeFile(path.join(destination, legacy ? "topic.json" : "manifest.json"), `${JSON.stringify(legacy ? topic : folderManifest("topic", topic), null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    await fs.rm(destination, { recursive: true, force: true });
    throw error;
  }
  return { topicId };
  });
}
