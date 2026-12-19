/**
 * Splitting a PDF quiz that holds several exams (each restarting at question 1, e.g. "Tuyển tập 10 đề")
 * into one quiz per exam. The PDF import saves the repeated numbers as `qN-duplicate-M`; the split puts
 * every exam back in its own quiz as q1…qN.
 */
export interface QuizExamSplitExam {
  /** 1-based exam number, in source order. */
  index: number;
  quizId: string;
  title: string;
  /** Source PDF pages the exam's questions come from. */
  pages: number[];
  /** Question IDs in the quiz being split, in exam order. */
  questionIds: string[];
}

export interface QuizExamSplitPlan {
  quizId: string;
  title: string;
  /** Empty when the quiz cannot (or need not) be split; `reason` then says why. */
  exams: QuizExamSplitExam[];
  reason?: string;
}

export interface QuizExamSplitResult {
  quizzes: Array<{ quizId: string; title: string; questionCount: number; manifestPath: string }>;
}

export interface QuizExamSplitDesktopApi {
  planQuizExamSplit(manifestPath: string): Promise<QuizExamSplitPlan>;
  /** Splits the quiz as planned and removes the original quiz folder. */
  splitQuizByExam(manifestPath: string): Promise<QuizExamSplitResult>;
}

export interface QuizExamSplitQuestion {
  id: string;
  /** Number printed in the source, e.g. 2 for both `q2` and `q2-duplicate-5`. */
  number: number;
  page?: number;
  /** Top of the question's first source element on `page`. */
  top?: number;
  order: number;
}

/** Number printed in the source, from `q2` or `q2-duplicate-5`; undefined for any other question ID. */
export function splitQuestionNumber(id: string): number | undefined {
  const match = /^q(\d+)(?:-duplicate-\d+)?$/.exec(id);
  return match ? Number(match[1]) : undefined;
}

/**
 * Groups questions into exams: questions are read in source order (page, then position on the page) and
 * a new exam starts whenever the printed number does not go up. Returns one group when nothing restarts.
 */
export function groupQuestionsByExam(questions: QuizExamSplitQuestion[]): QuizExamSplitQuestion[][] {
  const sorted = [...questions].sort((left, right) =>
    (left.page ?? Number.MAX_SAFE_INTEGER) - (right.page ?? Number.MAX_SAFE_INTEGER)
    || (left.top ?? Number.MAX_SAFE_INTEGER) - (right.top ?? Number.MAX_SAFE_INTEGER)
    || left.number - right.number || left.order - right.order);
  const exams: QuizExamSplitQuestion[][] = [];
  for (const question of sorted) {
    const current = exams.at(-1);
    if (!current || question.number <= current.at(-1)!.number) exams.push([question]);
    else current.push(question);
  }
  return exams;
}
