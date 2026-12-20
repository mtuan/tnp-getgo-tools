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
  /** The new folder (a topic inside the quiz's topic) that holds the exam quizzes. */
  folderId: string;
  folderTitle: string;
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
  /** Source section heading, e.g. "PHẦN I. TRẮC NGHIỆM". */
  category?: string;
  /** The exam the PDF import placed this question in (1-based), when it found several. */
  exam?: number;
}

/** An exam heading printed in the source ("ĐỀ SỐ 3", "Đề 3"), with where it sits. */
export interface QuizExamHeading { number: number; page: number; top: number }

/** Number printed in the source, from `q2` or `q2-duplicate-5`; undefined for any other question ID. */
export function splitQuestionNumber(id: string): number | undefined {
  const match = /^q(\d+)(?:-duplicate-\d+)?$/.exec(id);
  return match ? Number(match[1]) : undefined;
}

/** The exam number of a heading line such as "ĐỀ ÔN TẬP … – ĐỀ SỐ 1" (PDF text may drop spaces: "ĐỀSỐ1"), or "Đề 2". */
export function examHeadingNumber(text: string): number | undefined {
  const match = /(?:^|[^\p{L}])đề\s*(?:số\s*)?(\d{1,3})(?!\d)/iu.exec(text.normalize("NFC"));
  return match ? Number(match[1]) : undefined;
}

const sourceOrder = (left: QuizExamSplitQuestion, right: QuizExamSplitQuestion) =>
  (left.page ?? Number.MAX_SAFE_INTEGER) - (right.page ?? Number.MAX_SAFE_INTEGER)
  || (left.top ?? Number.MAX_SAFE_INTEGER) - (right.top ?? Number.MAX_SAFE_INTEGER)
  || left.number - right.number || left.order - right.order;

/**
 * Groups questions into exams, reading them in source order (page, then position on the page).
 * The exam the PDF import assigned to each question wins; a question without one joins the exam before it.
 * Without those, with two or more numbered exam headings ("ĐỀ SỐ 1", "ĐỀ SỐ 2", …) each question belongs to the last heading
 * above it. Otherwise a new exam starts where the printed number does not go up, unless that restart opens a
 * section the current exam has not had yet (Phần I 1–8, then Phần II 1–4 is one exam). One group when nothing splits.
 */
export function groupQuestionsByExam(questions: QuizExamSplitQuestion[], headings: QuizExamHeading[] = []): QuizExamSplitQuestion[][] {
  const sorted = [...questions].sort(sourceOrder);
  const assigned = new Set(sorted.flatMap(question => question.exam && question.exam > 0 ? [question.exam] : []));
  if (assigned.size > 1) {
    const byExam = new Map<number, QuizExamSplitQuestion[]>();
    let last = Math.min(...assigned);
    for (const question of sorted) {
      if (question.exam && question.exam > 0) last = question.exam;
      byExam.set(last, [...byExam.get(last) ?? [], question]);
    }
    return [...byExam.entries()].sort(([left], [right]) => left - right).map(([, group]) => group);
  }
  // A heading split over several text elements repeats its number: keep its first occurrence.
  const marks = [...headings].sort((left, right) => left.page - right.page || left.top - right.top)
    .filter((mark, index, all) => all.findIndex(other => other.number === mark.number) === index);
  const numbered = marks.length >= 2 && marks.every((mark, index) => index === 0 || mark.number > marks[index - 1].number);
  if (numbered) {
    const groups = marks.map(() => [] as QuizExamSplitQuestion[]);
    for (const question of sorted) {
      const position = { page: question.page ?? Number.MAX_SAFE_INTEGER, top: question.top ?? Number.MAX_SAFE_INTEGER };
      let index = 0;
      marks.forEach((mark, at) => { if (mark.page < position.page || (mark.page === position.page && mark.top <= position.top)) index = at; });
      groups[index].push(question);
    }
    return groups.filter(group => group.length);
  }
  const exams: Array<{ questions: QuizExamSplitQuestion[]; sections: Set<string> }> = [];
  for (const question of sorted) {
    const current = exams.at(-1);
    const section = question.category?.trim() ?? "";
    const restarts = current && question.number <= current.questions.at(-1)!.number;
    if (!current || (restarts && current.sections.has(section))) exams.push({ questions: [question], sections: new Set([section]) });
    else { current.questions.push(question); current.sections.add(section); }
  }
  return exams.map(exam => exam.questions);
}
