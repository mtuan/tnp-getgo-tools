import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import { competitionQuestionV2Schema, type CompetitionQuestionV2 } from "../../topics/domain/content-v2.js";
import { isContextQuestion } from "../../topics/domain/shared-context.js";
import { groupedQuizQuestionsRoute } from "../../topics/repository/content-source.js";
import { contentQuizDirectory, contentQuizManifestPath, contentTopicDirectory, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question } from "../../topics/repository/content-v2-repository.js";
import type { CliAiProvider } from "./cli-ai-provider.js";
import { sameAnswer } from "../domain/answer-agreement.js";
import { normalizePdfQuestions, stripAppendedChoices } from "./pdf-ai-generation.js";
import type { trackPdfImport } from "./pdf-import-progress.js";
import { needsPdfSourceReview, pdfSourceReviewPrefix, pdfTranscriptionMatches } from "./pdf-import-tolerance.js";

/** A source-review flag left by an older, stricter check that the saved wording now passes. */
function hasStaleSourceReview(question: CompetitionQuestionV2) {
  if (!needsPdfSourceReview(question) || typeof question.text.en !== "string") return false;
  const elements = (question.sourceContent?.elements ?? []) as Array<{ text?: string; page?: number; bbox?: number[] }>;
  const source = elements.flatMap(element => element.text?.trim() ? [element.text] : []).join("\n");
  const choices = "choices" in question.answer && question.answer.choices && typeof question.answer.choices === "object"
    ? Object.values(question.answer.choices as Record<string, unknown>).map(String) : [];
  const number = /^q(\d+)$/.exec(question.id)?.[1];
  return pdfTranscriptionMatches(question.text.en, choices, source, number ? Number(number) : undefined, elements);
}

function clearSourceReview(question: CompetitionQuestionV2) {
  if (!question.feedback) return;
  const note = (question.feedback.note ?? "").split(/(?<=\.)\s+(?=[A-Z])/).filter(part => !part.startsWith(pdfSourceReviewPrefix)).join(" ").trim();
  const imageWarning = /image|figure|crop|artwork/i.test(note.replace(/\b(?:p\d+|page-\d+)-[\w.-]+/gi, ""));
  question.feedback.issues = question.feedback.issues.filter(issue =>
    issue === "wrong-answer" || (issue === "missing-image" ? imageWarning : Boolean(note.replace(/Source answer unavailable or uncertain\./g, "").trim())));
  question.feedback.note = note || undefined;
}

const absent = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";
const hasText = (value: unknown) => typeof value === "string" && /[\p{L}\p{N}]/u.test(value) && !/^(?:todo|tbd)\b[.!?]*$/iu.test(value.trim());

const hasPrompt = (value: unknown) => Array.isArray(value) ? value.some(hasText) : hasText(value);

function hasMappedVietnamesePrompt(question: CompetitionQuestionV2) {
  if (!hasPrompt(question.text.vi)) return false;
  // A translation with the A–E choices appended is not a usable prompt.
  const en = [question.text.en].flat().join("\n"), vi = [question.text.vi ?? ""].flat().join("\n");
  if (stripAppendedChoices(vi, en) !== vi) return false;
  const images = (prompt: string | string[] | undefined) => [prompt ?? ""].flat()
    .flatMap(inlineImageAssetReferences);
  return JSON.stringify(images(question.text.en)) === JSON.stringify(images(question.text.vi));
}

function missingFields(question: CompetitionQuestionV2, languages: readonly ("en" | "vi")[]) {
  return languages.flatMap(language => [
    ...(!(language === "vi" ? hasMappedVietnamesePrompt(question) : hasPrompt(question.text[language]))
      ? [`${language} prompt`] : []),
    ...(!hasText(question.explanation?.[language]) ? [`${language} explanation`] : []),
  ]).concat(String(question.answer.correct ?? "").trim() ? [] : ["correct answer"]);
}

export async function backfillSavedPdfQuiz(
  root: string, topicId: string, quizId: string, source: string,
  codex: CliAiProvider, cancelled: () => boolean, progress: ReturnType<typeof trackPdfImport>, skip: ReadonlySet<string> = new Set(),
) {
  const directory = contentQuizDirectory(root, topicId, quizId);
  const matches = await fs.readFile(path.join(directory, "source.pdf"))
    .then(async saved => saved.equals(await fs.readFile(source)), error => {
      if (absent(error)) return false;
      throw error;
    });
  if (!matches) throw new Error(`The saved quiz ${quizId} has a different or missing source PDF.`);
  const ready = () => { if (cancelled()) throw new Error("PDF import cancelled."); };
  const [topic, quiz] = await Promise.all([loadContentV2Topic(root, topicId), loadContentV2Quiz(root, topicId, quizId)]);
  if (quiz.type !== "competition-paper") throw new Error("A competition paper is required.");
  const languages = quiz.supportedLanguages ?? ["en", "vi"];
  await progress.reuse("extract", "Matched the archived source PDF.");
  await progress.start("assemble");
  const targets: Array<{ name: string; bytes: Buffer; question: CompetitionQuestionV2 }> = [];
  const contextFiles = new Map<string, string>();
  for (const name of (await fs.readdir(path.join(directory, "questions"))).filter(name => name.endsWith(".json")).sort()) {
    ready();
    const bytes = await fs.readFile(path.join(directory, "questions", name));
    const question = competitionQuestionV2Schema.parse(JSON.parse(bytes.toString("utf8")));
    // Contexts have no answer or explanation to fill in; they are copied beside the questions that use them below.
    if (isContextQuestion(question as { kind?: unknown })) { contextFiles.set(name, bytes.toString("utf8")); continue; }
    if (skip.has(question.id) || (question.reviewStages?.static ?? question.status === "reviewed") || (!missingFields(question, languages).length && !hasStaleSourceReview(question))) continue;
    if (name !== `${question.id}.json` || !/^[\w-]+$/.test(question.id)) throw new Error(`Invalid question file ${name}.`);
    targets.push({ name, bytes, question });
  }
  await progress.done(`Found ${targets.length} unreviewed questions with missing content.`);
  await progress.start("normalize");
  const staging = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-backfill-"));
  try {
    await fs.mkdir(path.join(staging, "questions"));
    for (const [name, text] of contextFiles) await fs.writeFile(path.join(staging, "questions", name), text);
    // A question printed only in Vietnamese is translated into English first, then solved.
    const vietnameseOnly = (question: CompetitionQuestionV2) => !hasPrompt(question.text.en) && hasPrompt(question.text.vi);
    const solvable = targets.filter(({ question }) => (hasText(question.text.en) || vietnameseOnly(question)) && missingFields(question, languages).length);
    for (const { name, question } of solvable) {
      const text = vietnameseOnly(question) ? { en: "", vi: question.text.vi }
        : { en: question.text.en, ...(hasMappedVietnamesePrompt(question) ? { vi: question.text.vi } : {}) };
      await fs.writeFile(path.join(staging, "questions", name), JSON.stringify({ ...question, text, explanation: undefined }));
    }
    await normalizePdfQuestions(staging, solvable.map(({ question }) => question.id), codex, cancelled, progress, path.join(directory, "assets"),
      { grade: quiz.grade, topicGrades: (topic as { grades?: unknown[] }).grades,
        // This only fills missing text, answers and explanations; saved options are not touched.
        englishChoices: true });
    await progress.done("Finished solving and translating.");
    await progress.start("validate");
    ready();
    // Contexts that got their missing language; anything edited or reviewed meanwhile stays.
    for (const [name, original] of contextFiles) {
      const file = path.join(directory, "questions", name);
      const [before, after] = [await fs.readFile(file, "utf8"), await fs.readFile(path.join(staging, "questions", name), "utf8")];
      const context = competitionQuestionV2Schema.parse(JSON.parse(after));
      if (original !== before || after === before || (context.reviewStages?.static ?? context.status === "reviewed") || skip.has(context.id)) continue;
      await saveContentV2Question(root, topic, quiz, context);
    }
    let backup: string | undefined;
    let changed = 0;
    let unresolved = 0;
    for (const { name, bytes, question } of targets) {
      ready();
      const file = path.join(directory, "questions", name);
      const proposal = solvable.some(target => target.name === name) ? competitionQuestionV2Schema.parse(JSON.parse(
        await fs.readFile(path.join(staging, "questions", name), "utf8"))) : question;
      const next = structuredClone(question);
      let updated = false;
      if (hasStaleSourceReview(question)) { clearSourceReview(next); updated = true; }
      if (languages.includes("en") && !hasPrompt(question.text.en) && hasPrompt(proposal.text.en)) {
        next.text.en = proposal.text.en;
        updated = true;
      }
      if (languages.includes("vi") && !hasMappedVietnamesePrompt(question) && hasMappedVietnamesePrompt(proposal)) {
        next.text.vi = proposal.text.vi;
        updated = true;
      }
      const correct = proposal.answer.correct;
      const choices = "choices" in question.answer ? question.answer.choices : undefined;
      const choicesComplete = !choices || (typeof choices === "object" && Object.values(choices).every(value => value !== ""));
      if (choicesComplete && correct && !question.answer.correct) {
        next.answer = { ...question.answer, correct };
        updated = true;
        if (next.feedback) {
          next.feedback.issues = next.feedback.issues.filter(issue => issue !== "wrong-answer");
          next.feedback.note = next.feedback.note?.replace(/\bSource answer unavailable or uncertain\.\s*/gu, "").trim();
        }
      }
      // An explanation that reaches another answer than the one kept here would contradict it.
      const agrees = !question.answer.correct || sameAnswer(String(correct), String(question.answer.correct));
      if (choicesComplete && correct && proposal.explanation && agrees) {
        for (const language of languages) {
          const explanation = proposal.explanation[language];
          if (hasText(question.explanation?.[language]) || !hasText(explanation)) continue;
          next.explanation = { images: [], ...next.explanation, [language]: explanation };
          updated = true;
        }
      }
      if (updated) {
        if (!backup) {
          const parent = path.join(root, ".repair-backups");
          await fs.mkdir(parent, { recursive: true });
          backup = await fs.mkdtemp(path.join(parent, `pdf-import-${quizId}-`));
          const manifest = contentQuizManifestPath(root, topicId, quizId);
          const files = [manifest, path.join(directory, "publish-state.json")];
          for (const target of files) {
            const data = await fs.readFile(target).catch(error => { if (!absent(error)) throw error; });
            if (data) await writeVerifiedBackup(path.join(backup, path.basename(target)), data);
          }
          for (const target of targets) await writeVerifiedBackup(path.join(backup, target.name), target.bytes);
          await progress.update(`Verified pre-repair backup at ${path.relative(root, backup)}.`);
        }
        ready();
        if (!(await fs.readFile(file)).equals(bytes)) throw new Error(`Question ${question.id} changed during repair. Retry to use the latest version.`);
        await saveContentV2Question(root, topic, quiz, next);
        changed++;
      }
      const missing = missingFields(next, languages);
      if (missing.length) {
        unresolved++;
        await progress.update(`Review ${question.id}: missing ${missing.join(", ")}.`);
      }
    }
    await progress.done(`Updated ${changed} questions. ${unresolved} still need review.`);
    const route = groupedQuizQuestionsRoute(root, contentTopicDirectory(root, topicId), quizId).replace(/tab=questions$/, "tab=static");
    return { route, changed, unresolved };
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

async function writeVerifiedBackup(file: string, bytes: Buffer) {
  await fs.writeFile(file, bytes, { flag: "wx" });
  if (!(await fs.readFile(file)).equals(bytes)) throw new Error(`Backup verification failed for ${file}.`);
}
