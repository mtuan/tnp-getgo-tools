import { createHash } from "node:crypto";
import { sanitizeVietnamesePronunciationQuestion } from "../../quiz-editor/domain/pronunciation-safety.js";
import { z } from "zod";
import { marketplaceTopicStates } from "./marketplace-topic-state.js";
import { isTextContentIconRegion, isTextContentIconText, parseTextContentIcon, textContentIconColors, textContentIconThemes } from "../../../shared/domain/content-icon.js";
import { marketplaceContentAccess, type MarketplaceContentAccess } from "./marketplace-content-access.js";
export { localizedText, type LocalizedText } from "../../../shared/domain/localized-text.js";
export { automaticMarketplaceTopicTags } from "../../../shared/domain/topic-search-tags.js";
export { marketplaceContentAccess, type MarketplaceContentAccess } from "./marketplace-content-access.js";

// Increment when the published quiz payload or Storage layout changes so
// existing target hashes schedule one corrective sync.
// v17 forces one verified rewrite of public quiz summaries after inherited
// marketplace access became part of quiz publication identity.
// Bumping the contract makes existing published quiz bundles stale so their
// marketplace summaries are synchronized once under the corrected contract.
export const contentV2QuizPublishContractVersion = 17;
// Increment when topic documents or shared topic-asset publication changes.
export const contentV2TopicPublishContractVersion = 3;
// v5 separates compact browse facets from search prefixes so marketplace
// listings no longer persist their Cartesian product.
export const marketplaceTopicPublishContractVersion = 5;

export {
  marketplaceTopicState,
  marketplaceTopicStates,
  withMarketplaceTopicState,
  type MarketplaceTopicState,
} from "./marketplace-topic-state.js";

export const contentV2ReviewStatuses = [
  "draft",
  "pending",
  "reviewed",
  "rejected",
] as const;
export type ContentV2ReviewStatus = (typeof contentV2ReviewStatuses)[number];

const idSchema = z.string().regex(/^[a-z][a-z0-9_-]*$/);
const hashSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/)
  .optional();
export const contentSourceSchema = z.object({
  provider: z.string().min(1),
  url: z.string().url(),
  indexUrl: z.string().url().optional(),
  externalId: z.string().min(1).optional(),
  importedAt: z.string().datetime().optional(),
});
export type ContentSource = z.infer<typeof contentSourceSchema>;
export const extractedSourceElementSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["text", "image", "drawing"]),
  page: z.number().int().positive(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  text: z.string().optional(),
  asset: z.string().optional(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).passthrough();
export const extractedSourceContentSchema = z.object({
  schemaVersion: z.literal(1),
  document: z.string().min(1),
  pages: z.array(z.number().int().positive()).min(1),
  rawText: z.string(),
  elements: z.array(extractedSourceElementSchema),
});
export type ExtractedSourceContent = z.infer<typeof extractedSourceContentSchema>;
export const localizedTextSchema = z.union([
  z.string(),
  z.object({ en: z.string(), vi: z.string() }),
]);
const legacyIconSchema = z.string().refine(
  (value) => value.startsWith("asset:")
    || (value.startsWith("text:") && Boolean(parseTextContentIcon(value)))
    || (value.trim().length <= 16 && /\P{ASCII}/u.test(value)),
);
const iconSchema = z.union([
  legacyIconSchema,
  z.object({
    type: z.literal("text"),
    text: z.string().refine(isTextContentIconText),
    theme: z.enum(textContentIconThemes),
    flag: z.string().regex(/^[A-Z]{2}$/).optional(),
    region: z.string().refine(isTextContentIconRegion).optional(),
  }),
  z.object({ type: z.literal("text"), text: z.string(), color: z.string().regex(/^#[0-9a-f]{6}$/i) })
    .transform(({ type, text, color }) => ({ type, text, theme: textContentIconThemes.find(theme => textContentIconColors[theme] === color.toLowerCase()) ?? "violet" as const })),
  z.object({ type: z.literal("text"), text: z.string(), backgroundColor: z.string().regex(/^#[0-9a-f]{6}$/i), textColor: z.string().optional() })
    .transform(({ type, text, backgroundColor }) => ({ type, text, theme: textContentIconThemes.find(theme => textContentIconColors[theme] === backgroundColor.toLowerCase()) ?? "violet" as const })),
]).optional();
export const marketplaceTopicMetadataSchema = z.object({
  state: z.preprocess(
    (value) => value === "removed" ? "unlisted" : value,
    z.enum(marketplaceTopicStates),
  ).optional(),
  listed: z.boolean().default(false),
  shortDescription: z.string().default(""),
  fullDescription: z.string().default(""),
  featured: z.boolean().default(false),
  preview: z.boolean().default(false),
  experimental: z.boolean().default(false),
  subjects: z.array(z.string()).default([]),
  languages: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  learningObjectives: z.array(localizedTextSchema).default([]),
  ageRange: z.object({
    minimum: z.number().int().min(1).optional(),
    maximum: z.number().int().min(1).optional(),
  }).optional(),
  pricing: z.object({
    type: z.enum(["free", "subscription", "paid"]).default("free"),
    amount: z.number().nonnegative().optional(),
    currency: z.string().default("VND"),
    serviceCode: z.string().regex(/^[A-Z0-9_]+$/).optional(),
  }).default({ type: "free", currency: "VND" }),
}).passthrough();
export type MarketplaceTopicMetadata = z.infer<typeof marketplaceTopicMetadataSchema>;
export type MarketplaceTopicMetadataInput = Partial<MarketplaceTopicMetadata>;

function enabledMarketplaceMetadata(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const enabled = Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== false),
  );
  return Object.keys(enabled).length ? enabled : undefined;
}

const MARKETPLACE_SEARCH_TERM_LIMIT = 256;

function marketplaceSearchText(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(marketplaceSearchText);
  if (value && typeof value === "object") return Object.values(value as Record<string, unknown>).flatMap(marketplaceSearchText);
  return [];
}

function normalizeMarketplaceSearch(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d")
    .toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function marketplaceSearchTerms(values: unknown[]): string[] {
  const terms = new Set<string>();
  for (const source of values.flatMap(marketplaceSearchText)) {
    const normalized = normalizeMarketplaceSearch(source);
    const words = normalized.split(" ").filter(Boolean);
    for (const word of words) {
      for (let length = 1; length <= word.length; length += 1) terms.add(word.slice(0, length));
    }
    for (let start = 0; start < words.length; start += 1) {
      const compact = words.slice(start).join("-");
      for (let length = 1; length <= compact.length; length += 1) terms.add(compact.slice(0, length));
    }
    if (terms.size >= MARKETPLACE_SEARCH_TERM_LIMIT) break;
  }
  return [...terms].slice(0, MARKETPLACE_SEARCH_TERM_LIMIT);
}

function canonicalMarketplaceSubject(value: string): string {
  const normalized = normalizeMarketplaceSearch(value);
  return ({ math: "mathematics", maths: "mathematics", mathematics: "mathematics" } as Record<string, string>)[normalized] ?? normalized;
}

function marketplaceBrowseKeys(record: ContentV2Topic, marketplace: Record<string, unknown>): string[] {
  const audiences = marketplace.experimental === true ? ["admin"] : ["public", "admin"];
  const grades = [...new Set([
    ...(record.grades ?? []).map(String),
    ...("gradeGroups" in record && Array.isArray(record.gradeGroups) ? record.gradeGroups.flatMap(group => group.grades.map(String)) : []),
  ])];
  const subjects = [...new Set([
    ...(record.subjects ?? []),
    ...("subject" in record && typeof record.subject === "string" ? [record.subject] : []),
  ].map(canonicalMarketplaceSubject).filter(Boolean))];
  const bases = audiences.flatMap(audience => [
    audience,
    ...grades.map(grade => `${audience}|g:${grade}`),
    ...subjects.map(subject => `${audience}|s:${subject}`),
    ...grades.flatMap(grade => subjects.map(subject => `${audience}|g:${grade}|s:${subject}`)),
  ]);
  return [...new Set(bases)];
}

export function assertMarketplaceTopicPurchaseConfiguration(
  topic: Pick<ContentV2Topic, "id" | "marketplace">,
): void {
  if (marketplaceContentAccess(topic.marketplace) !== "paid") return;
  const amount = topic.marketplace?.pricing?.amount;
  const currency = topic.marketplace?.pricing?.currency;
  if (!Number.isSafeInteger(amount) || Number(amount) <= 0)
    throw new Error(`Exclusive topic ${topic.id} must have a positive whole-number price.`);
  if (currency !== "VND")
    throw new Error(`Exclusive topic ${topic.id} must use the supported VND currency.`);
}

export function assertMarketplaceQuizPurchaseConfiguration(
  topicId: string,
  quiz: Pick<ContentV2Quiz, "id" | "marketplace">,
  topicAccess: MarketplaceContentAccess,
): void {
  const explicitQuizAccess = quiz.marketplace?.pricing?.type;
  if (explicitQuizAccess === "paid" && topicAccess !== "paid")
    throw new Error(
      `Exclusive quiz ${topicId}/${quiz.id} must belong to an Exclusive topic because purchases are topic-level.`,
    );
}

export function sanitizeMarketplaceQuiz(
  record: ContentV2Quiz,
  inheritedAccess: MarketplaceContentAccess,
  questionCount?: number,
  supportsDynamic?: boolean,
): Record<string, unknown> {
  const {
    sharedCode: _sharedCode,
    deprecated: _deprecated,
    publishedHash: _publishedHash,
    publishedAt: _publishedAt,
    status: _status,
    ...summary
  } = contentV2QuizSchema.parse(record);
  const normalizedMarketplace = enabledMarketplaceMetadata(summary.marketplace);
  return {
    ...summary,
    marketplace: normalizedMarketplace,
    access: marketplaceContentAccess(record.marketplace, inheritedAccess),
    ...(questionCount === undefined ? {} : { questionCount }),
    ...(supportsDynamic ? { dynamic: true, supportsDynamic: true } : {}),
  };
}

export function sanitizeMarketplaceTopic(
  record: ContentV2Topic,
): Record<string, unknown> {
  const metadata = record.marketplace ?? {};
  const {
    publishedHash: _publishedHash,
    publishedAt: _publishedAt,
    ...marketplace
  } = metadata as MarketplaceTopicMetadataInput & {
    publishedHash?: string;
    publishedAt?: string;
  };
  const normalizedMarketplace = enabledMarketplaceMetadata(marketplace) ?? {};
  return {
    publishContractVersion: marketplaceTopicPublishContractVersion,
    topicId: record.id,
    title: record.title,
    description: record.description,
    icon: record.icon,
    publisherId: record.publisherId,
    publisher: record.publisher,
    ...normalizedMarketplace,
    shortDescription: record.description,
    fullDescription: record.description,
    subjects: record.subjects,
    languages: record.supportedLanguages,
    grades: record.grades,
    order: record.order,
    type: record.type,
    subject: "subject" in record ? record.subject : undefined,
    rounds: "rounds" in record ? record.rounds : undefined,
    gradeGroups: "gradeGroups" in record ? record.gradeGroups : undefined,
    browseKeys: marketplaceBrowseKeys(record, normalizedMarketplace),
    searchPrefixes: marketplaceSearchTerms([normalizedMarketplace.tags]),
    // Clear the legacy Cartesian search index when an existing listing is
    // republished. Keeping the field in the update mask removes its old weight
    // without requiring a separate migration write.
    filterKeys: [],
  };
}
const baseRecord = {
  schemaVersion: z.literal(2),
  id: idSchema,
  src: z.string().trim().min(1).optional(),
  icon: iconSchema,
  status: z.enum(contentV2ReviewStatuses).default("draft"),
  order: z.number().int().nonnegative().default(0),
  publishedHash: hashSchema,
  publishedAt: z.string().datetime().optional(),
  publisherId: idSchema.optional(),
  publisher: z.object({
    id: idSchema,
    displayName: z.string().min(1),
    verified: z.boolean().default(false),
  }).optional(),
  marketplace: marketplaceTopicMetadataSchema.partial().passthrough().optional(),
  source: contentSourceSchema.optional(),
};

export const competitionTopicSchema = z.object({
  ...baseRecord,
  contestId: idSchema.optional(),
  supportedLanguages: z.array(z.enum(["en", "vi"])).min(1).default(["en", "vi"]),
  title: localizedTextSchema,
  description: localizedTextSchema.default(""),
  subjects: z.array(z.string().min(1)).default([]),
  grades: z.array(z.number().int().min(0).max(12)).default([]),
  type: z.literal("competition"),
  subject: z.string().min(1),
  rounds: z
    .array(z.object({ id: idSchema, title: localizedTextSchema }))
    .default([]),
  gradeGroups: z
    .array(
      z.object({
        id: idSchema,
        title: localizedTextSchema,
        grades: z.array(z.number().int().nonnegative()),
      }),
    )
    .default([]),
});

export const kidLearningTopicSchema = z.object({
  ...baseRecord,
  supportedLanguages: z.array(z.enum(["en", "vi"])).min(1).default(["en", "vi"]),
  title: localizedTextSchema,
  description: localizedTextSchema.default(""),
  subjects: z.array(z.string().min(1)).default([]),
  grades: z.array(z.number().int().min(0).max(12)).default([]),
  type: z.literal("kid-learning"),
  recommendedAgeRange: z
    .object({
      minimum: z.number().int().min(1),
      maximum: z.number().int().min(1),
    })
    .refine(
      (value) => value.maximum >= value.minimum,
      "Maximum age must be at least minimum age.",
    ),
});

export const contentV2TopicSchema = z.discriminatedUnion("type", [
  competitionTopicSchema,
  kidLearningTopicSchema,
]);
export type ContentV2Topic = z.infer<typeof contentV2TopicSchema>;
export type ContentV2TopicType = ContentV2Topic["type"];

const baseQuiz = {
  ...baseRecord,
  title: z.string().min(1),
  description: z.string().default(""),
  topicId: idSchema,
  v3SourceQuizId: idSchema.optional(),
  sharedCode: z.string().default(""),
  deprecated: z.boolean().optional(),
};

export const defaultQuizSpeechSettings = {
  letterRate: 0.75,
  spellingRate: 0.5,
  wordRate: 0.65,
  meaningRate: 1,
  pauseMs: 500,
} as const;

const quizSpeechSettingsSchema = z.object({
  letterRate: z.number().min(0.25).max(2).default(0.75),
  spellingRate: z.number().min(0.25).max(2).default(0.5),
  wordRate: z.number().min(0.25).max(2).default(0.65),
  meaningRate: z.number().min(0.25).max(2).default(1),
  pauseMs: z.number().int().min(0).max(3000).default(500),
});

export const competitionPaperQuizSchema = z.object({
  ...baseQuiz,
  type: z.literal("competition-paper"),
  supportedLanguages: z.array(z.enum(["en", "vi"])).min(1).default(["en", "vi"]),
  grade: z.string().min(1),
  round: z.string().min(1),
  // Empty for an undated paper (no year is made up for it).
  year: z.string().default(""),
});

export const alphabetQuizSchema = z.object({
  ...baseQuiz,
  type: z.literal("alphabet"),
  language: z.enum(["en", "vi"]),
  speech: quizSpeechSettingsSchema.default(defaultQuizSpeechSettings),
});

export const spellingQuizSchema = z.object({
  ...baseQuiz,
  type: z.literal("spelling"),
  language: z.enum(["en", "vi"]),
});

export const pronunciationQuizSchema = z.object({
  ...baseQuiz,
  type: z.literal("pronunciation"),
  language: z.literal("vi"),
  speech: quizSpeechSettingsSchema.default(defaultQuizSpeechSettings),
});

export const contentV2QuizSchema = z.discriminatedUnion("type", [
  competitionPaperQuizSchema,
  alphabetQuizSchema,
  spellingQuizSchema,
  pronunciationQuizSchema,
]);
export type ContentV2Quiz = z.infer<typeof contentV2QuizSchema>;
export type ContentV2QuizType = ContentV2Quiz["type"];

const questionBase = {
  schemaVersion: z.literal(2),
  id: idSchema,
  src: z.string().trim().min(1).optional(),
  order: z.number().int().nonnegative(),
  status: z.enum(contentV2ReviewStatuses).default("pending"),
  source: contentSourceSchema.optional(),
  sourceContent: extractedSourceContentSchema.optional(),
};

const competitionStaticReviewSnapshotSchema = z.object({
  category: z.string().optional(),
  text: z.object({
    en: z.union([z.string(), z.array(z.string())]),
    vi: z.union([z.string(), z.array(z.string())]).optional(),
  }),
  assets: z.array(z.string().startsWith("asset:")).default([]),
  answer: z.record(z.unknown()),
  explanation: z.object({
    en: z.string().optional(),
    vi: z.string().optional(),
    images: z.array(z.string().startsWith("asset:")).default([]),
  }).optional(),
  solutions: z.array(z.object({
    title: localizedTextSchema,
    text: localizedTextSchema,
    sourceUrl: z.string().url().optional(),
  })).optional(),
});

export type CompetitionStaticReviewSnapshot = z.infer<typeof competitionStaticReviewSnapshotSchema>;

export const competitionQuestionV2Schema = z.object({
  ...questionBase,
  // A context question sits between two questions with a fractional order (20.5) so no question is renumbered.
  // One before the first question (order 0) sits between -1 and 0.
  order: z.number().gt(-1),
  type: z.literal("competition-question"),
  aiResponse: z.custom<NonNullable<import("../../../shared/domain/models.js").ContestQuizQuestionRecord["aiResponse"]>>().optional(),
  aiFixHistory: z.custom<NonNullable<import("../../../shared/domain/models.js").ContestQuizQuestionRecord["aiFixHistory"]>>().optional(),
  reviewStages: z.object({
    static: z.boolean(),
    dynamic: z.boolean(),
  }).optional(),
  staticReviewHistory: z.array(z.object({
    id: z.string().trim().min(1),
    changedAt: z.string().datetime(),
    reviewedAt: z.string().datetime().optional(),
    before: competitionStaticReviewSnapshotSchema,
    after: competitionStaticReviewSnapshotSchema,
  })).optional(),
  category: z.string().optional(),
  /** The marks printed for the question, kept out of its text (see printed-marks.ts). */
  marks: z.number().positive().optional(),
  aiInstruction: z.object({
    panelNotes: z.object({ static: z.string().optional(), dynamic: z.string().optional() }).optional(),
    text: z.string().trim().min(1).optional(),
    ignoreImage: z.boolean().optional(),
    useLatex: z.boolean().optional(),
    fixTranslation: z.union([
      z.literal("static-first"),
      z.literal(true),
    ]).transform(() => "static-first" as const).optional(),
    updatedAt: z.string().datetime(),
  }).refine((value) => Boolean(value.text || value.ignoreImage || value.fixTranslation || value.useLatex
    || value.panelNotes?.static?.trim() || value.panelNotes?.dynamic?.trim()), {
    message: "An AI instruction requires text or an enabled instruction setting.",
  }).optional(),
  text: z.object({
    en: z.union([z.string(), z.array(z.string())]),
    vi: z.union([z.string(), z.array(z.string())]).optional(),
  }),
  assets: z.array(z.string().startsWith("asset:")).default([]),
  answer: z.record(z.unknown()),
  explanation: z
    .object({
      en: z.string().optional(),
      vi: z.string().optional(),
      images: z.array(z.string().startsWith("asset:")).default([]),
    })
    .optional(),
  solutions: z.array(z.object({
    title: localizedTextSchema,
    text: localizedTextSchema,
    sourceUrl: z.string().url().optional(),
  })).optional(),
  feedback: z
    .object({
      issues: z.array(
        z.enum(["missing-image", "wrong-question", "wrong-answer"]),
      ),
      note: z.string().optional(),
      updatedAt: z.string().datetime(),
    })
    .optional(),
  dynamic: z
    .object({
      paramsGeneratorTs: z.string(),
      questionGeneratorTs: z.string(),
      originParamsTs: z.string(),
      explanationGeneratorTs: z.string(),
      compiledJs: z.string().optional(),
      quizBuilderApiVersion: z.number().int().positive().optional(),
    })
    .optional(),
  dynamicValidation: z.discriminatedUnion("status", [
    z.object({ status: z.literal("passed") }),
    z.object({ status: z.literal("error"), diagnostics: z.array(z.string()).min(1) }),
  ]).optional(),
  authoringMode: z.enum(["advanced-dynamic", "reference"]).optional(),
  reference: z.object({ questionNo: z.number().int().positive() }).optional(),
  /** `"context"`: a lead-in shared by later questions; text and images only, no number and no score (see shared-context.ts). */
  kind: z.literal("context").optional(),
  /** The ID of the context question this question uses (see shared-context.ts). */
  contextRef: z.string().trim().min(1).optional(),
  /** The words printed in a context's picture, for the AI and translation; players see the picture (see shared-context.ts). */
  transcript: z.object({ en: z.string(), vi: z.string().optional() }).optional(),
  /** Stays in the quiz in Tools; the Content V3 sync leaves it out and does not wait for its review. */
  syncIgnored: z.literal(true).optional(),
});
export type CompetitionQuestionV2 = z.infer<typeof competitionQuestionV2Schema>;

export const alphabetLetterV2Schema = z.object({
  ...questionBase,
  type: z.literal("alphabet-letter"),
  letter: z.string().min(1),
  uppercase: z.string().min(1),
  lowercase: z.string().min(1),
  pronunciation: z.string().optional(),
  resources: z
    .array(
      z.object({
        id: idSchema,
        title: z.string().min(1),
        url: z.string().url(),
        description: z.string().optional(),
        durationSeconds: z.number().int().positive().optional(),
      }),
    )
    .default([]),
});

const pronunciationCellSchema = z.object({
  text: z.string().min(1),
  speech: z.string().optional(),
  audio: z.string().optional(),
});

const pronunciationToneCellSchema = pronunciationCellSchema.extend({
  // An empty label is the unmarked Vietnamese ngang tone.
  text: z.string(),
});

const pronunciationFormCellSchema = pronunciationCellSchema.extend({
  // Unsafe generated syllables are blanked without shifting their tone column.
  text: z.string(),
});

export const pronunciationSoundV2Schema = z.object({
  ...questionBase,
  type: z.literal("pronunciation-sound"),
  title: z.string().optional(),
  letter: pronunciationCellSchema,
  tones: z.array(pronunciationToneCellSchema),
  sounds: z.array(z.object({
    sound: pronunciationCellSchema,
    forms: z.array(pronunciationFormCellSchema),
  })).min(1),
});

export function contentSourceFromExplanation(
  explanation: { en?: string; vi?: string; images?: string[] } | undefined,
): string | undefined {
  const values = [explanation?.en, explanation?.vi].filter(
    (value): value is string => typeof value === "string" && Boolean(value.trim()),
  );
  for (const value of values) {
    const labelledMarkdown = value.match(
      /\[(?:source|nguồn)\]\(\s*(?:<([^>]+)>|([^\s)]+))/iu,
    );
    const markdownTarget = labelledMarkdown?.[1] ?? labelledMarkdown?.[2];
    if (markdownTarget?.trim()) return markdownTarget.trim();
    const labelledUrl = value.match(
      /(?:source|nguồn)\s*:?\s*((?:https?|file):\/\/[^\s<>)\]]+)/iu,
    );
    if (labelledUrl?.[1]) return labelledUrl[1].replace(/[.,;:]+$/u, "");
  }
  return undefined;
}

const contentV2QuestionUnion = z.discriminatedUnion("type", [
  competitionQuestionV2Schema,
  alphabetLetterV2Schema,
  pronunciationSoundV2Schema,
]);
export const contentV2QuestionSchema = contentV2QuestionUnion.transform((record) => {
  if (record.src || record.type !== "competition-question") return record;
  const src = contentSourceFromExplanation(record.explanation);
  return src ? { ...record, src } : record;
});
export type ContentV2Question = z.infer<typeof contentV2QuestionSchema>;
export type ContentV2QuestionType = ContentV2Question["type"];

export interface ContentTypeDefinition {
  type: string;
  allowedParentTypes?: readonly string[];
  schemaVersion: 2;
}

export const contentV2Registry = {
  topics: {
    competition: { type: "competition", schemaVersion: 2 },
    "kid-learning": { type: "kid-learning", schemaVersion: 2 },
  },
  quizzes: {
    "competition-paper": {
      type: "competition-paper",
      schemaVersion: 2,
      allowedParentTypes: ["competition"],
    },
    alphabet: {
      type: "alphabet",
      schemaVersion: 2,
      allowedParentTypes: ["kid-learning"],
    },
    spelling: {
      type: "spelling",
      schemaVersion: 2,
      allowedParentTypes: ["kid-learning"],
    },
    pronunciation: {
      type: "pronunciation",
      schemaVersion: 2,
      allowedParentTypes: ["kid-learning"],
    },
  },
  questions: {
    "competition-question": {
      type: "competition-question",
      schemaVersion: 2,
      allowedParentTypes: ["competition-paper"],
    },
    "alphabet-letter": {
      type: "alphabet-letter",
      schemaVersion: 2,
      allowedParentTypes: ["alphabet"],
    },
    "pronunciation-sound": {
      type: "pronunciation-sound",
      schemaVersion: 2,
      allowedParentTypes: ["pronunciation"],
    },
  },
} as const satisfies Record<string, Record<string, ContentTypeDefinition>>;

export function assertContentV2Relationship(
  parentType: string,
  childType: string,
  level: "quiz" | "question",
): void {
  const definitions: Record<string, ContentTypeDefinition> =
    level === "quiz" ? contentV2Registry.quizzes : contentV2Registry.questions;
  const definition = definitions[childType];
  if (!definition?.allowedParentTypes?.includes(parentType)) {
    throw new Error(`${childType} is not allowed inside ${parentType}.`);
  }
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function withoutAuthoringMetadata<T extends Record<string, unknown>>(
  record: T,
): Omit<T, "status" | "publishedHash" | "publishedAt"> {
  const {
    status: _status,
    publishedHash: _publishedHash,
    publishedAt: _publishedAt,
    ...runtime
  } = record;
  return runtime;
}

export function sanitizeContentV2Topic(
  record: ContentV2Topic,
): Record<string, unknown> {
  const {
    marketplace,
    publisher: _publisher,
    publisherId: _publisherId,
    ...runtime
  } = withoutAuthoringMetadata(contentV2TopicSchema.parse(record));
  return {
    ...runtime,
    access: marketplaceContentAccess(marketplace),
  };
}

export function sanitizeContentV2Quiz(
  record: ContentV2Quiz,
): Record<string, unknown> {
  const {
    marketplace,
    deprecated: _deprecated,
    v3SourceQuizId: _v3SourceQuizId,
    ...runtime
  } = withoutAuthoringMetadata(contentV2QuizSchema.parse(record));
  const normalizedMarketplace = enabledMarketplaceMetadata(marketplace);
  return {
    ...runtime,
    ...(normalizedMarketplace ? { marketplace: normalizedMarketplace } : {}),
  };
}

export function sanitizeContentV2Question(
  record: ContentV2Question,
): Record<string, unknown> {
  const {
    status: _status,
    reviewStages: _reviewStages,
    staticReviewHistory: _staticReviewHistory,
    aiResponse: _aiResponse,
    aiFixHistory: _aiFixHistory,
    feedback: _feedback,
    aiInstruction: _aiInstruction,
    dynamicValidation: _dynamicValidation,
    sourceContent: _sourceContent,
    transcript: _transcript,
    syncIgnored: _syncIgnored,
    marks: _marks,
    ...runtime
  } = contentV2QuestionSchema.parse(record) as ContentV2Question & {
    aiInstruction?: unknown;
    dynamicValidation?: unknown;
    transcript?: unknown;
    syncIgnored?: unknown;
    marks?: unknown;
    feedback?: unknown;
    reviewStages?: unknown;
    staticReviewHistory?: unknown;
    aiResponse?: unknown;
    aiFixHistory?: unknown;
  };
  return sanitizeVietnamesePronunciationQuestion(runtime);
}

export function hashContentV2(value: unknown): string {
  return createHash("sha256").update(canonical(value)).digest("hex");
}
