import type { QuizQuestionRecord } from "../../../shared/domain/models.js";
import type { ContentV2Question } from "../../topics/domain/content-v2.js";

/** One saved question, read for a preview: in the content format (schemaVersion 2, as content-v3 keeps them), or an older record. */
export type SavedQuizQuestion = { question: ContentV2Question } | { record: QuizQuestionRecord };
