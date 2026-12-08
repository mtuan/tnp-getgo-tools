export interface PdfSourceBundleSectionSummary {
  id: "nipper" | "minor" | "benjamin" | "cadet" | "junior" | "student";
  label: string;
  grades: number[];
  pages: number[];
  questionCount: number;
  targetTopicId?: string;
  suggestedTopicId: string;
  linkedQuizId?: string;
  linkedQuizTitle?: string;
  linkedQuizRoute?: string;
  current: boolean;
}

export interface PdfSourceBundleSummary {
  fileName: string;
  sourcePdfPath: string;
  sourceSha256: string;
  pageCount: number;
  sections: PdfSourceBundleSectionSummary[];
}

export interface PdfSourceBundleDesktopApi {
  loadQuizSourceBundle(manifestPath: string): Promise<PdfSourceBundleSummary>;
  ensureQuizSourceBundleTopic(manifestPath: string, sectionId: PdfSourceBundleSectionSummary["id"]): Promise<{ topicId: string }>;
}
