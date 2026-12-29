import { useMemo, useRef } from "react";
import type { ContentV2Question, ContentV2Quiz, ContentV2Topic } from "../../../features/topics/domain/content-v2";
import type {
  AlphabetDictionary,
  AppSettings,
  ContestQuizQuestionRecord,
  ContestSettings,
  ContestSummary,
  QuizCrudInput,
  QuizQuestionRecord,
  QuizSummary,
  RepositoryViewData,
  SpeechLanguage,
  SpeechLanguageSettings,
} from "../../../shared/domain/models";
import { QuizManager, type QuizManagerApi } from "./QuizManager";
import { codeWithoutSavedMarks, withoutSavedMarks } from "../domain/printed-marks";
import { contentValuesEqual } from "../../quiz-editor/domain/question-comparison";
import { questionService } from "../../quiz-editor/components/question-service";
import { formatQuestionCode, normalizeDynamicCodeUnicodeEscapes } from "../../quiz-editor/domain/question-dynamics";
import { currentQuizBuilderApiVersion } from "../../../shared/domain/models";
import { codexQuestionGeneratorMarker, isAiCliModel } from "../../ai/domain/bulk-question-generation";
import { reconcileQuestionReviewSummary } from "../domain/content-v2-review-summary";
import { saveQuestionBatch } from "../domain/question-batch-save";

const defaultAlphabetQuizSpeechSettings = {
  letterRate: 0.75,
  spellingRate: 0.5,
  wordRate: 0.65,
  meaningRate: 1,
  pauseMs: 500,
} as const;

interface Props {
  locale: AppSettings["locale"];
  speechSettings: AppSettings["speech"];
  snapshot: RepositoryViewData;
  initialRoute: string;
  onSnapshotChange(snapshot: RepositoryViewData): void;
  onRouteChange(route: string, options?: { reopen?: boolean }): void;
  onOpenJobs(): void;
  onBackActionChange(action: (() => void) | null): void;
  onSpeechSettingsChange(language: SpeechLanguage, settings: SpeechLanguageSettings): Promise<void>;
  version?: "v1" | "v2";
  dataset?: "v2" | "v3";
}

type TopicDefinition = {
  subject: number;
  defaultQuizType: QuizSummary["type"];
};
type QuizDefinition = {
  managerType(): QuizSummary["type"];
};

/** Adding a new content type requires a registry entry and adapter, not another page. */
export const contentV2ManagerRegistry = {
  topics: {
    competition: { subject: 1, defaultQuizType: "contest" },
    "kid-learning": { subject: 2, defaultQuizType: "alphabet" },
  } satisfies Record<ContentV2Topic["type"], TopicDefinition>,
  quizzes: {
    "competition-paper": { managerType: () => "contest" },
    alphabet: {
      managerType: () => "alphabet",
    },
    spelling: {
      managerType: () => "alphabet",
    },
    pronunciation: {
      managerType: () => "pronunciation",
    },
  } satisfies Record<ContentV2Quiz["type"], QuizDefinition>,
  questions: {
    "competition-question": { managerType: "question" },
    "alphabet-letter": { managerType: "alphabet" },
    "pronunciation-sound": { managerType: "pronunciation" },
  } satisfies Record<ContentV2Question["type"], { managerType: "question" | "alphabet" | "pronunciation" }>,
};

function managerSettings(topic: RepositoryViewData["contentV2"]["topics"][number]): ContestSettings {
  const definition = contentV2ManagerRegistry.topics[topic.type];
  return {
    book: {
      code: topic.id,
      src: topic.src,
      title: topic.title,
      titleVi: typeof topic.localizedTitle === "object" ? topic.localizedTitle.vi : topic.title,
      description: topic.description,
      descriptionVi: typeof topic.localizedDescription === "object" ? topic.localizedDescription.vi : topic.description,
      subjects: topic.subjects,
      supportedGrades: topic.grades,
      supportedLanguages: topic.supportedLanguages,
      icon: topic.icon,
      topicType: topic.type,
      subject: definition.subject,
      isActive: true,
    },
    rounds: topic.rounds?.map((round) => ({
      roundCode: round.id.toUpperCase(),
      roundName: round.title,
      roundNameVi: typeof round.localizedTitle === "object" ? round.localizedTitle.vi : round.title,
      description: "",
    })) ?? [{ roundCode: "MAIN", roundName: "Main Round", description: "" }],
    grades: topic.gradeGroups?.map((group) => ({
      gradeName: group.title,
      gradeNameVi: typeof group.localizedTitle === "object" ? group.localizedTitle.vi : group.title,
      grades: group.grades,
    })) ?? [{ gradeName: "K", grades: [0] }],
    categories: [],
    quizRules: [],
  };
}

export function adaptContentV2Snapshot(snapshot: RepositoryViewData): RepositoryViewData {
  const contests: ContestSummary[] = snapshot.contentV2.topics.map((topic) => ({
    id: topic.id,
    title: topic.title,
    description: topic.description,
    subject: contentV2ManagerRegistry.topics[topic.type].subject,
    isActive: true,
    settingsPath: topic.filePath,
    settings: managerSettings(topic),
  }));
  const quizzes: QuizSummary[] = snapshot.contentV2.quizzes.map((quiz) => {
    const questions = snapshot.contentV2.questions.filter(
      (question) => question.topicId === quiz.topicId && question.quizId === quiz.id,
    );
    return ({
    key: quiz.key,
    relativePath: `content-v2/topics/${quiz.topicId}/quizzes/${quiz.id}`,
    manifestPath: quiz.filePath,
    id: quiz.id,
    src: quiz.src,
    legacyId: quiz.id,
    contest: quiz.topicId,
    title: quiz.title,
    description: quiz.description || quiz.marketplace?.fullDescription || quiz.marketplace?.shortDescription || "",
    icon: quiz.icon,
    sharedCode: quiz.sharedCode,
    type: contentV2ManagerRegistry.quizzes[quiz.type].managerType(),
    language: quiz.type === "alphabet" || quiz.type === "spelling" || quiz.type === "pronunciation" ? quiz.language : undefined,
    supportedLanguages: quiz.supportedLanguages,
    grade: quiz.grade ?? null,
    round: quiz.round ?? null,
    year: quiz.year ?? null,
    contentStatus: quiz.status === "reviewed" ? "reviewed" : "generated",
    deploymentStatus: !quiz.publishedHash ? "not-uploaded" : quiz.publishedHash === quiz.localHash ? "uploaded" : "outdated",
    hasSourcePdf: quiz.hasSourcePdf,
    hasRawJson: false,
    hasQuizTs: false,
    questionStorageVersion: "questions-v1",
    hasGeneratedArtifact: false,
    artifactHash: null,
    publishedHash: quiz.publishedHash,
    publishedAt: quiz.publishedAt,
    marketplace: quiz.marketplace,
    localContentHash: quiz.localHash,
    questionCount: questions.filter((question) => !question.syncIgnored).length,
    reviewedQuestionCount: questions.filter((question) => question.status === "reviewed" && !question.syncIgnored).length,
    dynamic: quiz.dynamic,
    deprecated: quiz.deprecated,
    migrationErrorCount: 0,
    quizBuilderApiVersion: currentQuizBuilderApiVersion,
    modifiedAt: snapshot.loadedAt,
  }); });
  return { ...snapshot, contests, quizzes };
}

export function contentV2QuestionNumber(id: string, order: number): number {
  const match = id.match(/^(?:q|letter-)(\d+)$/i);
  return Number(match?.[1] ?? order + 1);
}

export function toManagerQuestion(question: ContentV2Question): QuizQuestionRecord {
  if (question.type === "alphabet-letter")
    return {
      type: "alphabet",
      question_no: contentV2QuestionNumber(question.id, question.order),
      src: question.src,
      letter: question.letter,
      uppercase: question.uppercase,
      lowercase: question.lowercase,
      ...(question.pronunciation ? { pronunciation: question.pronunciation } : {}),
      resources: Array.isArray(question.resources) ? question.resources : [],
      ...(question.status === "reviewed" ? { status: "verified" } : question.status === "rejected" ? { status: "rejected" } : {}),
    };
  if (question.type === "pronunciation-sound")
    return { type: "pronunciation-sound", question_no: contentV2QuestionNumber(question.id, question.order), src: question.src, title: question.title, letter: question.letter, tones: question.tones, sounds: question.sounds, ...(question.status === "reviewed" ? { status: "verified" } : question.status === "rejected" ? { status: "rejected" } : {}) };
  return {
    question_no: contentV2QuestionNumber(question.id, question.order),
    src: question.src,
    reviewStages: question.reviewStages ?? {
      static: question.status === "reviewed",
      dynamic: question.status === "reviewed",
    },
    staticReviewHistory: question.staticReviewHistory,
    aiResponse: question.aiResponse,
    aiFixHistory: question.aiFixHistory,
    category: question.category,
    ...(question.marks ? { marks: question.marks } : {}),
    aiInstruction: question.aiInstruction,
    dynamicValidation: question.dynamicValidation,
    text_en: question.text.en,
    text_vn: question.text.vi,
    image_datas: question.assets,
    answer: question.answer,
    explanation: question.explanation,
    source: question.source,
    solutions: question.solutions,
    feedback: question.feedback,
    ...(question.kind ? { kind: question.kind, contextId: question.id } : {}),
    ...(question.transcript ? { contextTranscript: question.transcript } : {}),
    ...(question.contextRef ? { contextRef: question.contextRef } : {}),
    ...(question.syncIgnored ? { syncIgnored: true as const } : {}),
    ...(question.authoringMode === "reference" && question.reference
      ? { authoringMode: "reference", reference: question.reference }
      : question.dynamic
        ? {
            authoringMode: "advanced-dynamic",
            advancedDynamic: normalizeDynamicCodeUnicodeEscapes(question.dynamic),
          }
        : {}),
    ...(question.status === "reviewed" ? { status: "verified" } : question.status === "rejected" ? { status: "rejected" } : {}),
  };
}

function reviewStatus(question: QuizQuestionRecord): "pending" | "reviewed" | "rejected" {
  return question.status === "verified" ? "reviewed" : question.status === "rejected" ? "rejected" : "pending";
}

export function fromManagerQuestion(
  stored: ContentV2Question,
  question: QuizQuestionRecord,
  compiledJs?: string,
): ContentV2Question {
  if (stored.type === "alphabet-letter" && question.type === "alphabet")
    return { ...stored, src: question.src?.trim() || undefined, status: reviewStatus(question), letter: question.letter, uppercase: question.uppercase, lowercase: question.lowercase, pronunciation: question.pronunciation || undefined, resources: Array.isArray(question.resources) ? question.resources : [] };
  if (stored.type === "pronunciation-sound" && question.type === "pronunciation-sound")
    return { ...stored, src: question.src?.trim() || undefined, status: reviewStatus(question), title: question.title || undefined, letter: question.letter ?? stored.letter, tones: question.tones ?? stored.tones, sounds: question.sounds ?? stored.sounds };
  if (stored.type !== "competition-question" || question.type === "alphabet")
    throw new Error("Question type does not match its stored v2 contract.");
  const dynamic = question.advancedDynamic;
  const explanationSource = question.explanation && typeof question.explanation === "object" && !Array.isArray(question.explanation)
    ? question.explanation as Record<string, unknown>
    : undefined;
  const explanation = explanationSource
    ? {
        en: typeof explanationSource.en === "string" ? explanationSource.en : "",
        ...(typeof explanationSource.vi === "string" ? { vi: explanationSource.vi } : {}),
        images: Array.isArray(explanationSource.images) ? explanationSource.images.filter(
          (value): value is string => typeof value === "string" && value.startsWith("asset:"),
        ) : [],
      }
    : undefined;
  return {
    ...stored,
    ...(question.type === undefined || question.type === "question" ? {
      aiResponse: (question as ContestQuizQuestionRecord).aiResponse,
      aiFixHistory: (question as ContestQuizQuestionRecord).aiFixHistory,
    } : {}),
    src: question.src?.trim() || undefined,
    status: reviewStatus(question),
    reviewStages: (question as ContestQuizQuestionRecord).reviewStages,
    category: typeof question.category === "string" && question.category ? question.category : undefined,
    aiInstruction: (question as ContestQuizQuestionRecord).aiInstruction,
    text: { en: (question.text_en ?? "") as string | string[], ...(question.text_vn ? { vi: question.text_vn as string | string[] } : {}) },
    assets: Array.isArray(question.image_datas) ? question.image_datas.filter((value): value is string => typeof value === "string" && value.startsWith("asset:")) : [],
    answer: (question.answer ?? {}) as Record<string, unknown>,
    explanation,
    feedback: question.feedback,
    authoringMode: question.authoringMode === "reference"
      ? "reference"
      : dynamic
        ? "advanced-dynamic"
        : undefined,
    reference: question.authoringMode === "reference" ? question.reference : undefined,
    // A record without the field (from an editor that does not know it) keeps the stored link; an undefined value unlinks.
    contextRef: "contextRef" in question
      ? (question as ContestQuizQuestionRecord).contextRef || undefined
      : stored.contextRef,
    // Same rule as contextRef: only a record that has the field changes it.
    syncIgnored: "syncIgnored" in question
      ? (question as ContestQuizQuestionRecord).syncIgnored || undefined
      : stored.syncIgnored,
    dynamic: question.authoringMode !== "reference" && dynamic
      ? {
          paramsGeneratorTs: isAiCliModel(question.aiResponse?.model) && !dynamic.paramsGeneratorTs.includes(codexQuestionGeneratorMarker)
            ? `${codexQuestionGeneratorMarker}\n${dynamic.paramsGeneratorTs}`
            : dynamic.paramsGeneratorTs,
          questionGeneratorTs: dynamic.questionGeneratorTs,
          originParamsTs: dynamic.originParamsTs,
          explanationGeneratorTs: dynamic.explanationGeneratorTs,
          ...(compiledJs ? { compiledJs, quizBuilderApiVersion: currentQuizBuilderApiVersion } : {}),
        }
      : undefined,
  };
}

export async function saveContentV2ManagerQuestion(
  topicId: string,
  quizId: string,
  stored: ContentV2Question,
  question: QuizQuestionRecord,
  dataset?: "v2" | "v3",
): Promise<ContentV2Question> {
  return window.getgo.saveContentV2Question(topicId, quizId, await prepareContentV2ManagerQuestion(stored, question), dataset);
}

/** Keeps a printed "(5 marks)" that is already saved as metadata out of the text and the dynamic code. */
function questionWithoutSavedMarks(question: QuizQuestionRecord, marks: number | undefined): QuizQuestionRecord {
  if (!marks || !("text_en" in question)) return question;
  const text = withoutSavedMarks({ en: question.text_en, vi: question.text_vn || undefined }, marks);
  const dynamic = question.advancedDynamic;
  return {
    ...question, text_en: text.en, ...(text.vi === undefined ? {} : { text_vn: text.vi }),
    ...(dynamic ? { advancedDynamic: { ...dynamic, questionGeneratorTs: codeWithoutSavedMarks(dynamic.questionGeneratorTs, marks) } } : {}),
  } as QuizQuestionRecord;
}

async function prepareContentV2ManagerQuestion(
  stored: ContentV2Question,
  question: QuizQuestionRecord,
): Promise<ContentV2Question> {
  const formattedQuestion = questionWithoutSavedMarks(await formatQuestionCode(question),
    stored.type === "competition-question" ? stored.marks : undefined);
  const dynamic = formattedQuestion.authoringMode !== "reference"
    ? formattedQuestion.advancedDynamic
    : undefined;
  const dynamicSourceChanged = Boolean(
    dynamic && stored.type === "competition-question" && (
      dynamic.paramsGeneratorTs !== stored.dynamic?.paramsGeneratorTs
      || dynamic.questionGeneratorTs !== stored.dynamic?.questionGeneratorTs
      || dynamic.originParamsTs !== stored.dynamic?.originParamsTs
      || dynamic.explanationGeneratorTs !== stored.dynamic?.explanationGeneratorTs
    ),
  );
  const dynamicCompilationRequired = Boolean(
    dynamic
    && stored.type === "competition-question"
    && (dynamicSourceChanged || !stored.dynamic?.compiledJs?.trim()),
  );
  const compiledJs = dynamic
    ? dynamicCompilationRequired
      ? await questionService.compileDynamicDraft(
          formattedQuestion as ContestQuizQuestionRecord,
        )
      : stored.type === "competition-question"
        ? stored.dynamic?.compiledJs
        : undefined
    : undefined;
  const next = fromManagerQuestion(stored, formattedQuestion, compiledJs);
  if (next.type === "competition-question" && stored.type === "competition-question"
    && (dynamicSourceChanged || Boolean(stored.dynamic) !== Boolean(next.dynamic)
      || (stored.dynamicValidation?.status === "passed"
        && JSON.stringify([next.text, next.answer, next.assets]) !== JSON.stringify([stored.text, stored.answer, stored.assets])))) {
    delete next.dynamicValidation;
  }
  return next;
}

function findQuiz(snapshot: RepositoryViewData, manifestPath: string) {
  const quiz = snapshot.contentV2.quizzes.find((item) => item.filePath === manifestPath);
  if (!quiz) throw new Error("The v2 quiz is no longer available.");
  return quiz;
}

function findQuestionSummary(snapshot: RepositoryViewData, topicId: string, quizId: string, number: string | number) {
  const value = String(number);
  const summary = snapshot.contentV2.questions.find((item) => item.topicId === topicId && item.quizId === quizId && (item.id === value || String(contentV2QuestionNumber(item.id, item.order)) === value));
  if (!summary) throw new Error(`Question ${value} was not found.`);
  return summary;
}

export function ContentV2QuizManager(props: Props) {
  const dataset = props.dataset ?? "v2";
  // Bulk saves run several requests from one API closure; reconcile each against the latest snapshot, not the
  // one captured when the closure was built, or later saves revert earlier ones and the page flickers.
  const latestSnapshot = useRef(props.snapshot);
  latestSnapshot.current = props.snapshot;
  const managerSnapshot = useMemo(
    () => adaptContentV2Snapshot(props.snapshot),
    [props.snapshot],
  );
  const api = useMemo<QuizManagerApi>(() => {
    const refresh = (next: RepositoryViewData) => {
      props.onSnapshotChange(next);
      return adaptContentV2Snapshot(next);
    };
    const reloadFromFiles = async (topicId?: string) => {
      const loaded = await window.getgo.loadContentV2Route(topicId, dataset);
      const contentV2 = topicId ? {
        ...loaded.content,
        topics: props.snapshot.contentV2.topics.map((topic) =>
          topic.id === topicId ? loaded.content.topics[0] ?? topic : topic),
        quizzes: [...props.snapshot.contentV2.quizzes.filter((quiz) => quiz.topicId !== topicId), ...loaded.content.quizzes],
        questions: [...props.snapshot.contentV2.questions.filter((question) => question.topicId !== topicId), ...loaded.content.questions],
      } : loaded.content;
      return refresh({ ...props.snapshot, repositoryPath: loaded.repositoryPath, loadedAt: loaded.loadedAt, issues: contentV2.issues, contentV2 });
    };
    const loadQuestions = async (manifestPath: string) => {
      const quiz = findQuiz(props.snapshot, manifestPath);
      const summaries = props.snapshot.contentV2.questions.filter((item) => item.topicId === quiz.topicId && item.quizId === quiz.id).sort((a, b) => a.order - b.order);
      return Promise.all(summaries.map(async (item) => toManagerQuestion(await window.getgo.loadContentV2Question(quiz.topicId, quiz.id, item.id, dataset))));
    };
    const managerApi: QuizManagerApi = {
      inspectContentSafety: window.getgo.inspectContentSafety,
      loadTopicsOverview: () => reloadFromFiles(),
      loadTopicQuizzes: async (topicId) => {
        const routeData = await window.getgo.loadContentV2Route(topicId, dataset);
        const loadedTopic = routeData.content.topics.find((topic) => topic.id === topicId);
        if (!loadedTopic)
          throw new Error(`Topic response mismatch: expected ${topicId}.`);
        const summaries = routeData.content.quizzes;
        const hydrated = {
          ...latestSnapshot.current,
          contentV2: {
            ...routeData.content,
            topics: latestSnapshot.current.contentV2.topics.map((topic) =>
              topic.id === topicId ? loadedTopic : topic,
            ),
            quizzes: [
              ...latestSnapshot.current.contentV2.quizzes.filter((quiz) => quiz.topicId !== topicId),
              ...summaries,
            ],
            questions: [
              ...latestSnapshot.current.contentV2.questions.filter((question) => question.topicId !== topicId),
              ...routeData.content.questions,
            ],
          },
        };
        latestSnapshot.current = hydrated;
        props.onSnapshotChange(hydrated);
        return adaptContentV2Snapshot(hydrated).quizzes.filter((quiz) => quiz.contest === topicId);
      },
      getAiMigrationJobs: window.getgo.getAiMigrationJobs,
      migrateLegacyQuizzes: async () => ({ snapshot: managerSnapshot, migratedQuizIds: [], failures: [] }),
      startAiMigrationJob: window.getgo.startAiMigrationJob,
      startTopicAiMigrationJob: window.getgo.startTopicAiMigrationJob,
      startAllTopicsAiMigrationJob: window.getgo.startAllTopicsAiMigrationJob,
      showInFolder: window.getgo.showInFolder,
      showQuizQuestionInFolder: async (manifestPath, number) => {
        const quiz = findQuiz(props.snapshot, manifestPath);
        const question = findQuestionSummary(props.snapshot, quiz.topicId, quiz.id, number);
        await window.getgo.showInFolder(question.filePath);
      },
      loadQuizQuestions: loadQuestions,
      loadAlphabetDictionary: async (manifestPath) => {
        const quiz = findQuiz(props.snapshot, manifestPath);
        const resources = await window.getgo.loadContentV2QuizResources(quiz.topicId, quiz.id);
        return (resources.dictionary ?? { schemaVersion: 1, words: [] }) as AlphabetDictionary;
      },
      saveAlphabetDictionary: async (manifestPath, dictionary) => {
        const quiz = findQuiz(props.snapshot, manifestPath);
        await window.getgo.saveContentV2QuizDictionary(
            quiz.topicId,
            quiz.id,
            dictionary,
          );
        await reloadFromFiles(quiz.topicId);
        return dictionary;
      },
      saveQuizQuestion: async (manifestPath, question) => {
        const quiz = findQuiz(props.snapshot, manifestPath);
        const summary = findQuestionSummary(props.snapshot, quiz.topicId, quiz.id, question.question_no);
        const stored = await window.getgo.loadContentV2Question(quiz.topicId, quiz.id, summary.id, dataset);
        const next = await saveContentV2ManagerQuestion(
          quiz.topicId,
          quiz.id,
          stored,
          question,
          dataset,
        );
        latestSnapshot.current = reconcileQuestionReviewSummary(
          latestSnapshot.current,
          quiz.topicId,
          quiz.id,
          stored,
          next,
        );
        props.onSnapshotChange(latestSnapshot.current);
        return toManagerQuestion(next);
      },
      saveQuizQuestions: async (manifestPath, questions, onFailure) => {
        // Prepare (format/compile) in parallel, then write serially: saves share the quiz manifest's temp file.
        const quiz = findQuiz(props.snapshot, manifestPath);
        const saved: Array<{ stored: ContentV2Question; next: ContentV2Question }> = [];
        try {
          await saveQuestionBatch({
            records: questions,
            onFailure,
            prepare: async (question) => {
              const summary = findQuestionSummary(props.snapshot, quiz.topicId, quiz.id, question.question_no);
              const stored = await window.getgo.loadContentV2Question(quiz.topicId, quiz.id, summary.id, dataset);
              return { stored, next: await prepareContentV2ManagerQuestion(stored, question) };
            },
            write: async ({ stored, next }) => {
              saved.push({ stored, next: await window.getgo.saveContentV2Question(quiz.topicId, quiz.id, next, dataset) });
            },
          });
        } finally {
          latestSnapshot.current = saved.reduce((snapshot, item) =>
            reconcileQuestionReviewSummary(snapshot, quiz.topicId, quiz.id, item.stored, item.next), latestSnapshot.current);
          props.onSnapshotChange(latestSnapshot.current);
        }
        return saved.map((item) => toManagerQuestion(item.next));
      },
      saveNormalizedQuestions: async (manifestPath, changes) => {
        const quiz = findQuiz(props.snapshot, manifestPath);
        const prepared = await Promise.all(changes.map(async ({ before, after }) => {
          const summary = findQuestionSummary(props.snapshot, quiz.topicId, quiz.id, before.question_no);
          const stored = await window.getgo.loadContentV2Question(quiz.topicId, quiz.id, summary.id, "v3");
          if (!contentValuesEqual(toManagerQuestion(stored), before))
            throw new Error(`Question ${before.question_no} changed while normalization was running.`);
          return { before: stored, after: await prepareContentV2ManagerQuestion(stored, after) };
        }));
        const result = await window.getgo.saveContentV3QuizNormalization(quiz.topicId, quiz.id, prepared);
        const originals = new Map(prepared.map(({ before }) => [before.id, before]));
        latestSnapshot.current = result.saved.reduce((snapshot, next) =>
          reconcileQuestionReviewSummary(snapshot, quiz.topicId, quiz.id, originals.get(next.id)!, next), latestSnapshot.current);
        if (result.saved.length) props.onSnapshotChange(latestSnapshot.current);
        return {
          ...result,
          saved: result.saved.map(item => toManagerQuestion(item) as ContestQuizQuestionRecord),
          failed: result.failed.map(id => String(changes[prepared.findIndex(({ before }) => before.id === id)]?.before.question_no ?? id)),
        };
      },
      markAllQuizQuestionsReviewed: async (manifestPath) => {
        const quiz = findQuiz(props.snapshot, manifestPath);
        await window.getgo.markAllContentV2QuizQuestionsReviewed(
          quiz.topicId,
          quiz.id,
        );
        await reloadFromFiles(quiz.topicId);
        const loaded = await window.getgo.loadContentV2Route(quiz.topicId);
        const summaries = loaded.content.questions.filter((item) => item.quizId === quiz.id).sort((a, b) => a.order - b.order);
        return Promise.all(summaries.map(async (item) => toManagerQuestion(await window.getgo.loadContentV2Question(quiz.topicId, quiz.id, item.id))));
      },
      resetQuizQuestion: async (manifestPath, question) => {
        const quiz = findQuiz(props.snapshot, manifestPath);
        const summary = findQuestionSummary(props.snapshot, quiz.topicId, quiz.id, question.question_no);
        return toManagerQuestion(await window.getgo.loadContentV2Question(quiz.topicId, quiz.id, summary.id, dataset));
      },
      createQuizQuestion: async (manifestPath) => {
        const quiz = findQuiz(props.snapshot, manifestPath);
        const order = props.snapshot.contentV2.questions.filter((item) => item.topicId === quiz.topicId && item.quizId === quiz.id).length;
        const id = `q${order + 1}`;
        const record: ContentV2Question = quiz.type === "alphabet"
          ? { schemaVersion: 2, id: `letter-${order + 1}`, type: "alphabet-letter", order, status: "pending", letter: "?", uppercase: "?", lowercase: "?", resources: [] }
          : quiz.type === "pronunciation"
            ? { schemaVersion: 2, id, type: "pronunciation-sound", order, status: "pending", title: "Bảng phát âm", letter: { text: "b", speech: "bờ" }, tones: [{ text: "", speech: "thanh ngang" }], sounds: [{ sound: { text: "a" }, forms: [{ text: "ba" }] }] }
          : {
              schemaVersion: 2,
              id,
              type: "competition-question",
              order,
              status: "pending",
              text: { en: "", ...(quiz.supportedLanguages.includes("vi") ? { vi: "" } : {}) },
              assets: [],
              answer: { type: "input", correct: "" },
              explanation: { en: "", ...(quiz.supportedLanguages.includes("vi") ? { vi: "" } : {}), images: [] },
            };
        await window.getgo.saveContentV2Question(quiz.topicId, quiz.id, record);
        return { question: toManagerQuestion(record), snapshot: await reloadFromFiles(quiz.topicId) };
      },
      createContextQuestion: async (manifestPath, beforeQuestionNo) => {
        const quiz = findQuiz(props.snapshot, manifestPath);
        const before = findQuestionSummary(props.snapshot, quiz.topicId, quiz.id, beforeQuestionNo);
        const created = await window.getgo.createContentV2ContextQuestion(quiz.topicId, quiz.id, before.id, dataset);
        const adapted = await reloadFromFiles(quiz.topicId);
        const questions = await Promise.all(adapted.contentV2.questions
          .filter((item) => item.topicId === quiz.topicId && item.quizId === quiz.id)
          .sort((a, b) => a.order - b.order)
          .map(async (item) => toManagerQuestion(await window.getgo.loadContentV2Question(quiz.topicId, quiz.id, item.id, dataset))));
        return { contextId: created.id, questions, snapshot: adapted };
      },
      deleteQuizQuestion: async (manifestPath, number) => {
        const quiz = findQuiz(props.snapshot, manifestPath);
        const summary = findQuestionSummary(props.snapshot, quiz.topicId, quiz.id, number);
        const records = await loadQuestions(manifestPath);
        const dependents = records.filter((record) =>
          record.authoringMode === "reference"
          && record.reference?.questionNo === Number(number));
        if (dependents.length)
          throw new Error(
            `Question ${number} is referenced by question${dependents.length === 1 ? "" : "s"} ${dependents.map((record) => record.question_no).join(", ")}. Update those references before deleting it.`,
          );
        await window.getgo.deleteContentV2Question(quiz.topicId, quiz.id, summary.id);
        const adapted = await reloadFromFiles(quiz.topicId);
        const questions = await Promise.all(adapted.contentV2.questions.filter((item) => item.topicId === quiz.topicId && item.quizId === quiz.id).sort((a, b) => a.order - b.order).map(async (item) => toManagerQuestion(await window.getgo.loadContentV2Question(quiz.topicId, quiz.id, item.id))));
        return { questions, snapshot: adapted };
      },
      reorderQuizQuestions: async (manifestPath, numbers) => {
        const quiz = findQuiz(props.snapshot, manifestPath);
        const records: QuizQuestionRecord[] = [];
        for (const [order, number] of numbers.entries()) {
          const summary = findQuestionSummary(props.snapshot, quiz.topicId, quiz.id, number);
          const stored = await window.getgo.loadContentV2Question(quiz.topicId, quiz.id, summary.id);
          const next = { ...stored, order } as ContentV2Question;
          await window.getgo.saveContentV2Question(quiz.topicId, quiz.id, next);
          records.push(toManagerQuestion(next));
        }
        return { questions: records, snapshot: await reloadFromFiles(quiz.topicId) };
      },
      publishQuiz: async (topicId, quizId) => {
        const result = await window.getgo.publishContentV2Quiz(topicId, quizId);
        const next = await reloadFromFiles(topicId);
        const quiz = next.contentV2.quizzes.find((item) => item.topicId === topicId && item.id === quizId);
        return { contestId: topicId, quizId, contentHash: result.contentHash, questionCount: quiz?.questionCount ?? 0, publishedAt: result.publishedAt };
      },
      forceSyncContentV2Quiz: async (topicId, quizId) => {
        await window.getgo.publishContentV2Quiz(topicId, quizId, true);
        await reloadFromFiles(topicId);
      },
      publishContentV2Topic: async (topicId) => {
        const result = await window.getgo.publishContentV2Topic(topicId);
        await reloadFromFiles(topicId);
        return result;
      },
      loadContentV2Topic: window.getgo.loadContentV2Topic,
      saveContentV2Topic: async (topic) => { await window.getgo.saveContentV2Topic(topic); return reloadFromFiles(topic.id); },
      setContentV2MarketplaceState: (target, ids, state, topicId) =>
        window.getgo.setContentV2MarketplaceState(target, ids, state, topicId),
      applyContentV2MarketplaceAccess: window.getgo.applyContentV2MarketplaceAccess,
      loadContentV2Quiz: (topicId, quizId) => window.getgo.loadContentV2Quiz(topicId, quizId, dataset),
      saveContentV2Quiz: async (topicId, quiz) => {
        await window.getgo.saveContentV2Quiz(topicId, quiz, dataset);
        return reloadFromFiles(topicId);
      },
      publishMarketplaceTopic: async (topicId, state) => {
        const result = await window.getgo.publishMarketplaceTopic(topicId, state);
        await reloadFromFiles(topicId);
        return result;
      },
      deleteQuiz: async (manifestPath) => {
        const quiz = findQuiz(props.snapshot, manifestPath);
        await window.getgo.deleteContentV2Quiz(quiz.topicId, quiz.id);
        return reloadFromFiles(quiz.topicId);
      },
      updateQuiz: async (manifestPath, input) => {
        const summary = findQuiz(props.snapshot, manifestPath);
        const stored = await window.getgo.loadContentV2Quiz(summary.topicId, summary.id, dataset);
        // An editor for one quiz concern must preserve every unrelated field,
        // especially marketplace state. Reconstructing a partial quiz here used
        // to drop marketplace and let its default resolve to "unlisted".
        const { shortDescription: _shortDescription, fullDescription: _fullDescription, subjects: _subjects, languages: _languages, ...remainingMarketplace } = stored.marketplace ?? {};
        const common = { ...stored, src: input.src?.trim() || undefined, title: input.title, description: input.description ?? "", icon: input.icon || undefined, sharedCode: input.sharedCode ?? stored.sharedCode, status: input.status === "reviewed" ? "reviewed" as const : stored.status, marketplace: { ...remainingMarketplace, subjects: input.subject ? [input.subject] : [] } };
        const next: ContentV2Quiz = input.type === "contest"
          ? { ...common, type: "competition-paper", supportedLanguages: input.supportedLanguages?.length ? input.supportedLanguages : stored.type === "competition-paper" ? stored.supportedLanguages : ["en", "vi"], grade: input.grade ?? "Unknown", round: input.round ?? "main", year: input.year ?? "Unknown" }
          : input.type === "pronunciation"
            ? { ...common, type: "pronunciation", language: "vi", speech: stored.type === "pronunciation" ? stored.speech : defaultAlphabetQuizSpeechSettings }
            : { ...common, type: "alphabet", language: input.language ?? "en", speech: stored.type === "alphabet" ? stored.speech : defaultAlphabetQuizSpeechSettings };
        await window.getgo.saveContentV2Quiz(summary.topicId, next, dataset);
        return reloadFromFiles(summary.topicId);
      },
      createQuiz: async (topicId, input: QuizCrudInput) => {
        const topic = await window.getgo.loadContentV2Topic(topicId, dataset);
        const order = props.snapshot.contentV2.quizzes.filter((item) => item.topicId === topicId).length;
        const quiz: ContentV2Quiz = topic.type === "kid-learning"
          ? input.type === "pronunciation"
            ? { schemaVersion: 2, id: input.id, src: input.src?.trim() || undefined, topicId, type: "pronunciation", title: input.title, icon: input.icon || undefined, description: input.description ?? "", marketplace: { subjects: input.subject ? [input.subject] : [] }, sharedCode: input.sharedCode ?? "", status: "pending", order, language: "vi", speech: defaultAlphabetQuizSpeechSettings }
            : { schemaVersion: 2, id: input.id, src: input.src?.trim() || undefined, topicId, type: "alphabet", title: input.title, icon: input.icon || undefined, description: input.description ?? "", marketplace: { subjects: input.subject ? [input.subject] : [] }, sharedCode: input.sharedCode ?? "", status: "pending", order, language: input.language ?? "en", speech: defaultAlphabetQuizSpeechSettings }
          : { schemaVersion: 2, id: input.id, src: input.src?.trim() || undefined, topicId, type: "competition-paper", title: input.title, icon: input.icon || undefined, description: input.description ?? "", marketplace: { subjects: input.subject ? [input.subject] : [] }, sharedCode: input.sharedCode ?? "", status: "pending", order, supportedLanguages: input.supportedLanguages?.length ? input.supportedLanguages : topic.supportedLanguages, grade: input.grade ?? "Unknown", round: input.round ?? "main", year: input.year ?? "Unknown" };
        await window.getgo.saveContentV2Quiz(topicId, quiz, dataset);
        return reloadFromFiles(topicId);
      },
      createContest: async (settings) => {
        const order = props.snapshot.contentV2.topics.length;
        const topic: ContentV2Topic = settings.book.topicType === "kid-learning"
          ? { schemaVersion: 2, id: settings.book.code, src: settings.book.src?.trim() || undefined, type: "kid-learning", title: { en: settings.book.title, vi: settings.book.titleVi ?? settings.book.title }, icon: settings.book.icon || undefined, description: { en: settings.book.description ?? "", vi: settings.book.descriptionVi ?? settings.book.description ?? "" }, subjects: settings.book.subjects ?? [], grades: settings.book.supportedGrades ?? [], status: "pending", order, supportedLanguages: settings.book.supportedLanguages ?? ["en", "vi"], recommendedAgeRange: { minimum: 3, maximum: 7 } }
          : { schemaVersion: 2, id: settings.book.code, src: settings.book.src?.trim() || undefined, type: "competition", title: { en: settings.book.title, vi: settings.book.titleVi ?? settings.book.title }, icon: settings.book.icon || undefined, description: { en: settings.book.description ?? "", vi: settings.book.descriptionVi ?? settings.book.description ?? "" }, subjects: settings.book.subjects ?? ["mathematics"], grades: settings.book.supportedGrades ?? [], supportedLanguages: settings.book.supportedLanguages ?? ["en", "vi"], status: "pending", order, subject: settings.book.subjects?.[0] ?? "mathematics", rounds: [], gradeGroups: [] };
        await window.getgo.saveContentV2Topic(topic, dataset);
        return reloadFromFiles();
      },
      updateContest: async (id, settings) => {
        const stored = await window.getgo.loadContentV2Topic(id, dataset);
        const common = {
          schemaVersion: 2 as const,
          id: stored.id,
          src: settings.book.src?.trim() || undefined,
          title: { en: settings.book.title, vi: settings.book.titleVi ?? settings.book.title },
          icon: settings.book.icon || undefined,
          description: { en: settings.book.description ?? "", vi: settings.book.descriptionVi ?? settings.book.description ?? "" },
          subjects: settings.book.subjects ?? (stored.type === "competition" ? [stored.subject] : stored.subjects),
          grades: settings.book.supportedGrades ?? stored.grades,
          supportedLanguages: settings.book.supportedLanguages ?? stored.supportedLanguages,
          status: stored.status,
          order: stored.order,
          publisherId: stored.publisherId,
          publisher: stored.publisher,
          marketplace: stored.marketplace,
          publishedHash: stored.publishedHash,
          publishedAt: stored.publishedAt,
        };
        const next: ContentV2Topic = settings.book.topicType !== "kid-learning"
          ? {
              ...common,
              type: "competition",
              contestId: stored.type === "competition" ? stored.contestId : undefined,
              subject: common.subjects[0] ?? (stored.type === "competition" ? stored.subject : "mathematics"),
              rounds: settings.rounds.map((round, index) => ({
                id: String(round.roundCode ?? `round-${index + 1}`).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `round-${index + 1}`,
                title: { en: String(round.roundName ?? round.roundCode ?? `Round ${index + 1}`), vi: String(round.roundNameVi ?? round.roundName ?? round.roundCode ?? `Round ${index + 1}`) },
              })),
              gradeGroups: settings.grades.map((grade, index) => ({
                id: `grade-${index + 1}`,
                title: { en: String(grade.gradeName ?? `Grade ${index + 1}`), vi: String(grade.gradeNameVi ?? grade.gradeName ?? `Grade ${index + 1}`) },
                grades: Array.isArray(grade.grades) ? grade.grades.filter((value): value is number => typeof value === "number") : [],
              })),
            }
          : {
              ...common,
              type: "kid-learning",
              supportedLanguages: stored.type === "kid-learning" ? stored.supportedLanguages : ["en", "vi"],
              recommendedAgeRange: stored.type === "kid-learning" ? stored.recommendedAgeRange : { minimum: 3, maximum: 7 },
            };
        await window.getgo.saveContentV2Topic(next, dataset);
        return reloadFromFiles(id);
      },
      deleteContest: async (id) => { await window.getgo.deleteContentV2Topic(id); return reloadFromFiles(); },
    };
    if (dataset === "v2") return managerApi;
    const allowed = new Set(["inspectContentSafety", "loadTopicsOverview", "loadTopicQuizzes", "getAiMigrationJobs",
      "showInFolder", "showQuizQuestionInFolder", "loadQuizQuestions", "saveQuizQuestion", "saveQuizQuestions", "saveNormalizedQuestions", "resetQuizQuestion", "loadContentV2Quiz",
      "updateQuiz", "updateContest"]);
    return new Proxy(managerApi, {
      get(target, key) {
        if (typeof key === "string" && allowed.has(key)) return Reflect.get(target, key);
        return undefined;
      },
    });
  }, [dataset, managerSnapshot, props]);
  return <QuizManager locale={props.locale} speechSettings={props.speechSettings} snapshot={managerSnapshot} initialRoute={props.initialRoute} onSnapshotChange={props.onSnapshotChange} onRouteChange={props.onRouteChange} onOpenJobs={props.onOpenJobs} onBackActionChange={props.onBackActionChange} onSpeechSettingsChange={props.onSpeechSettingsChange} api={api} routeMode="topics" version={props.version} dataset={dataset} />;
}
