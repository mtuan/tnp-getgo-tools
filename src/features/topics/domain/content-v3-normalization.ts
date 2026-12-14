import type { ContentV2Question } from "./content-v2.js";

export type QuizNormalizationChange = {
  before: ContentV2Question;
  after: ContentV2Question;
};

export type QuizNormalizationSaveResult = {
  saved: ContentV2Question[];
  failed: string[];
  backupPath: string;
};
