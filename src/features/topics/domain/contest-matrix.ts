import { pairKey, type ContestCoverage, type CoverageCell, type CoverageQuiz, type DistinctPair, type PlacedQuiz } from "./contest-coverage.js";
import { isCutOf, levelSlug, plainText, type CatalogFile } from "./contest-source-candidates.js";
import { levelRank } from "./contest-grid.js";
import { hasMainRound, sortRounds } from "./contest-rounds.js";

/**
 * A contest laid out as rounds and grades (columns) by year (rows), each cell telling what the contest has for that
 * year, grade and round: the distinct papers the source sites hold (each with its copies, and whether it is
 * converted to a quiz), the quizzes, and what that adds up to. Regions are not columns: a region's paper is one of
 * the cell's papers.
 */

/**
 * done: every paper found is converted (or quizzes fill it); available: some paper found is not converted yet;
 * missing: the cell should have a paper and nothing was found; not-held: marked as not held; none: nothing expected.
 */
export type MatrixStatus = "done" | "available" | "missing" | "not-held" | "none";

/** One paper of a cell: copies of the same paper (on several sites, or twice on one), and the quizzes made from it. */
export interface MatrixPaper {
  key: string;
  /** "Đề 2", "Inter · Đề 1", or "" for the cell's only paper. */
  name: string;
  region?: string;
  copies: CatalogFile[];
  /** Byte-identical files on other sites, by the copy they repeat (its item key): one entry, every place kept in view. */
  twins: Record<string, CatalogFile[]>;
  quizzes: PlacedQuiz[];
}

/** A quiz or source file marked as a copy of a better one, and the key of the one kept. */
export interface MatrixMarked { key: string; keep: string; file?: CatalogFile; quiz?: PlacedQuiz }

export interface MatrixCell {
  key: string;
  round: string;
  grade: string;
  year: number;
  status: MatrixStatus;
  papers: MatrixPaper[];
  /** Every quiz of the slot; those no paper found matches too. */
  quizzes: PlacedQuiz[];
  /** Mock and practice quizzes of the slot: listed, never counted. */
  extras: PlacedQuiz[];
  /** A paper with several copies, or a slot with more quizzes than papers: one to choose or merge. */
  duplicate: boolean;
  /** The two items of each pair still to decide on (copies, or quizzes of one paper): why the cell is \`duplicate\`. */
  undecided: Array<[string, string]>;
  /** The folder's own slots behind the cell (a region each), for marking it held or not. */
  slots: CoverageCell[];
  /** Quizzes and copies marked as duplicates of another: shown, not counted. */
  marked: MatrixMarked[];
  /** Pairs of the cell's quizzes and copies checked and found to be different papers: both kept and counted. */
  distinct: DistinctPair[];
}

export interface MatrixColumn { key: string; round: string; grade: string; topicId?: string }

export interface ContestMatrix {
  columns: MatrixColumn[];
  /** Newest first. */
  years: number[];
  cells: Record<string, MatrixCell>;
  /** Papers whose year or grade could not be read, and quizzes with no year: kept in view, not in the table. */
  unplaced: { files: CatalogFile[]; quizzes: CoverageQuiz[] };
  /** Source files that are not papers (answers, practice, other). */
  others: CatalogFile[];
}

/** A quiz's and a source file's key in a cell, as duplicate marks name them. */
export const quizItemKey = (quiz: PlacedQuiz) => `quiz:${quiz.topicId}/${quiz.quizId}`;
export const fileItemKey = (file: CatalogFile) => `file:${file.path ?? file.url}${file.pages ? `#${file.pages[0]}-${file.pages[1]}` : ""}`;

export const matrixCellKey = (round: string, grade: string, year: number) => `${round}|${grade}|${year}`;

const isPaper = (file: CatalogFile) => file.facts.kind === "paper" || file.facts.kind === "compilation";

/** "ĐỀ SỐ 02: …", "Đề thi số 3", "Exam 4" → 2, 3, 4. */
function examNumber(heading: string | undefined): number | undefined {
  const match = /^(?:de(?: thi)? so|de|exam|test|paper) ?0*(\d{1,3})\b/.exec(plainText(heading ?? ""));
  return match ? Number(match[1]) : undefined;
}

/**
 * A file's exam number. An exam cut out of a PDF into its own file ("… (site/all.pdf, pages 33–37)", the label
 * contest-source-import gives it) is that exam of the cell's files and has its number.
 */
function numberIn(file: CatalogFile, files: CatalogFile[]): number | undefined {
  const cutOf = files.find(exam => isCutOf(file, exam));
  return examNumber(file.heading) ?? examNumber(cutOf?.heading);
}

/**
 * The exam number a PDF's own name gives: "Toan_Timo_lop_4_de_2_", "LOP_1_CA_2_…", "DE_VONG_LOAI_SO_2" → 2. A copy
 * placed in the contest's archive names the PDF it came from in its label.
 */
function nameNumber(file: CatalogFile): number | undefined {
  const names = [file.path ?? file.url, /\(([^()]+\.pdf)[^()]*\)$/i.exec(file.label ?? "")?.[1] ?? ""];
  for (const name of names) {
    const match = /\b(?:de(?: thi)?(?: vong loai)?(?: so)?|ca) 0*(\d{1,2})\b/.exec(plainText(name.split("/").pop() ?? ""));
    if (match) return Number(match[1]);
  }
  return undefined;
}

/**
 * The number that tells a file from the others of its cell when no heading numbers it: files named "đề 1" and "đề 2"
 * are two papers. One number says nothing on its own (a file with none may be the same paper), so only two different
 * ones split; a file with none then stays with the lowest, still to decide on.
 */
function splitNumber(file: CatalogFile, files: CatalogFile[]): number | undefined {
  const numbers = files.filter(other => other.facts.region === file.facts.region && other.facts.paperRound === file.facts.paperRound
    && numberIn(other, files) === undefined).map(nameNumber).filter(number => number !== undefined);
  return new Set(numbers).size > 1 ? nameNumber(file) ?? Math.min(...numbers) : undefined;
}

/** A paper of a cell: its region, its own round's name when shown inside another (Pre-NE) and, for one exam of a compilation, its number there. */
function paperOf(file: CatalogFile, files: CatalogFile[]): { key: string; name: string; region?: string } {
  const region = file.facts.region || undefined;
  const heading = numberIn(file, files);
  const number = heading ?? splitNumber(file, files);
  const name = [region, file.facts.paperRound, number !== undefined ? `#${number}` : ""].filter(Boolean).join(" · ");
  // A name's number is kept apart from a heading's: "đề 2" of one site is not exam 2 of another's compilation.
  return { key: [region ?? "", heading ?? (number !== undefined ? `name ${number}` : ""), ...file.facts.paperRound ? [file.facts.paperRound] : []].join("|"), name, ...(region ? { region } : {}) };
}

/** Two items marked as different papers. */
type Apart = (a: string, b: string) => boolean;

/** Whether a quiz was made from this copy: the copy, or a twin of it, has the hash of the quiz's source file. */
const madeFrom = (quiz: PlacedQuiz, paper: MatrixPaper, copy: CatalogFile) => Boolean(quiz.sourceSha256)
  && [copy, ...paper.twins[fileItemKey(copy)] ?? []].some(file => file.sha256 === quiz.sourceSha256);

/**
 * Splits a paper whose copies were checked to differ: a copy different from every other one is a paper of its own.
 * A converted paper is compared as its quiz, so a mark on the quiz counts for the copy it was made from too (with no
 * hash to tell, the first copy it is not marked different from), and the other way round.
 */
function splitPaper(paper: MatrixPaper, marked: Apart): { papers: MatrixPaper[]; left: PlacedQuiz[]; apart: Apart } {
  // The copy a quiz was made from comes first: the quiz's badge stands for it, and the others get their own.
  const isSource = (copy: CatalogFile) => paper.quizzes.some(quiz => madeFrom(quiz, paper, copy));
  const copies = [...paper.copies.filter(isSource), ...paper.copies.filter(copy => !isSource(copy))];
  const same = new Map<string, string[]>();
  const link = (a: string, b: string) => same.set(a, [...same.get(a) ?? [a], b]);
  for (const quiz of paper.quizzes) {
    const key = quizItemKey(quiz);
    const source = copies.find(copy => madeFrom(quiz, paper, copy)) ?? copies.find(copy => !marked(key, fileItemKey(copy)));
    if (source) { link(key, fileItemKey(source)); link(fileItemKey(source), key); }
  }
  const apart: Apart = (a, b) => (same.get(a) ?? [a]).some(x => (same.get(b) ?? [b]).some(y => marked(x, y)));
  const keys = copies.map(fileItemKey);
  const alone = copies.filter((_, index) => keys.length > 1 && keys.every((other, at) => at === index || apart(keys[index], other)));
  if (!alone.length) return { papers: [{ ...paper, copies }], left: [], apart };
  const rest = copies.filter(copy => !alone.includes(copy));
  // In the copies' order, so a quiz with no hash stays with the first.
  const papers = copies.flatMap(copy => alone.includes(copy) ? [{ ...paper, key: `${paper.key}|${fileItemKey(copy)}`, copies: [copy], quizzes: [] }]
    : copy === rest[0] ? [{ ...paper, copies: rest, quizzes: [] }] : []);
  return { papers, left: matchQuizzes(papers, paper.quizzes, marked), apart };
}

/**
 * Pairs each paper with the quizzes made from it: by the source file's hash, then by region, then in order. Returns
 * the quizzes no paper matches. A quiz marked different from every copy of a paper is not guessed to be of it.
 */
function matchQuizzes(papers: MatrixPaper[], quizzes: PlacedQuiz[], marked: Apart): PlacedQuiz[] {
  const mayBe = (paper: MatrixPaper, quiz: PlacedQuiz) => !paper.copies.every(copy => marked(quizItemKey(quiz), fileItemKey(copy)));
  const left = [...quizzes];
  const take = (paper: MatrixPaper, test: (quiz: PlacedQuiz) => boolean) => {
    const index = left.findIndex(quiz => mayBe(paper, quiz) && test(quiz));
    if (index >= 0) paper.quizzes.push(...left.splice(index, 1));
  };
  for (const paper of papers) {
    // An exam's cut-out, set beside it as a twin, has a hash of its own.
    for (let index = left.length - 1; index >= 0; index -= 1) if (paper.copies.some(copy => madeFrom(left[index], paper, copy))) paper.quizzes.push(...left.splice(index, 1));
  }
  for (const paper of papers) if (!paper.quizzes.length && paper.region) take(paper, quiz => quiz.region === paper.region);
  for (const paper of papers) if (!paper.quizzes.length) take(paper, quiz => !papers.some(other => other.region && other.region === quiz.region));
  // A quiz left over belongs to the slot's only paper, if it has one: a second quiz of the same paper.
  if (papers.length === 1) {
    papers[0].quizzes.push(...left.filter(quiz => mayBe(papers[0], quiz)));
    return left.filter(quiz => !mayBe(papers[0], quiz));
  }
  return left;
}

export function contestMatrix(folder: string, coverage: ContestCoverage): ContestMatrix {
  const catalog = coverage.sources?.catalog ?? [];
  const papers = catalog.filter(isPaper);
  const placed = papers.filter(file => file.facts.year && file.facts.level);
  const topicSlug = new Map(coverage.levels.map(level => [level.topicId, levelSlug(level.topicId, folder)]));
  const slugTopic = new Map([...topicSlug].map(([topic, slug]) => [slug, topic]));
  const order = new Map(coverage.levels.map(level => [levelSlug(level.topicId, folder), level.order]));
  const keepOf = new Map((coverage.duplicates ?? []).map(entry => [entry.item, entry.keep]));
  // An exam marked as a duplicate takes the file cut out of it along, unless that file is the one kept.
  for (const file of placed) {
    const exam = keepOf.has(fileItemKey(file)) ? undefined : placed.find(other => isCutOf(file, other));
    const keep = exam && keepOf.get(fileItemKey(exam));
    if (keep && keep !== fileItemKey(file)) keepOf.set(fileItemKey(file), keep);
  }
  const distinct = new Set((coverage.distinct ?? []).map(pair => pairKey(...pair)));
  const markedApart: Apart = (a, b) => distinct.has(pairKey(a, b));
  // Some two of these not yet checked: a copy or quiz still to decide on.
  const undecided = (keys: string[], apart: Apart) => keys.flatMap((a, index) => keys.slice(index + 1).filter(b => !apart(a, b)).map(b => [a, b] as [string, string]));
  const held = (cell: CoverageCell) => cell.status !== "not-expected" || cell.quizzes.length + cell.extras.length > 0;

  // Columns: each round's grades, from the folder's slots and the source papers.
  const rounds = sortRounds(folder, [...coverage.rounds, ...placed.map(file => file.facts.round ?? "")]);
  const gradesOf = (round: string) => [...new Set([
    ...coverage.cells.filter(cell => cell.round === round && held(cell)).map(cell => topicSlug.get(cell.level) ?? cell.level),
    ...placed.filter(file => (file.facts.round ?? "") === round).map(file => file.facts.level!),
  ])].sort((a, b) => levelRank(a, order.get(a) ?? 50) - levelRank(b, order.get(b) ?? 50));
  const columns = rounds.flatMap(round => gradesOf(round).map(grade => ({
    key: `${round}|${grade}`, round, grade, ...(slugTopic.has(grade) ? { topicId: slugTopic.get(grade)! } : {}),
  })));

  const years = [...new Set([...coverage.cells.filter(held).map(cell => cell.year), ...placed.map(file => file.facts.year!)])].sort((a, b) => b - a);
  // Where the folder says nothing (a grade with no topic, a contest not started): a cell is expected when its round
  // was held that year (some grade has a paper) and its grade has papers in that round in other years.
  const roundYears = new Set(placed.map(file => `${file.facts.round ?? ""}|${file.facts.year}`));
  const cells: Record<string, MatrixCell> = {};
  for (const column of columns) for (const year of years) {
    const slots = column.topicId ? coverage.cells.filter(cell => cell.level === column.topicId && cell.year === year && cell.round === column.round) : [];
    const all = placed.filter(file => file.facts.level === column.grade && file.facts.year === year && (file.facts.round ?? "") === column.round);
    // Marked copies leave the papers; they are listed with the one kept instead.
    const files = all.filter(file => !keepOf.has(fileItemKey(file)));
    const byPaper = new Map<string, MatrixPaper>();
    for (const file of files) {
      const paper = paperOf(file, files);
      const entry = byPaper.get(paper.key) ?? { ...paper, copies: [], twins: {}, quizzes: [] };
      // The same bytes (and pages) on another site are one copy, not a second one to choose between.
      // Neither is an exam and the file cut out of it.
      const same = entry.copies.find(copy => (file.sha256 && copy.sha256 === file.sha256 && String(copy.pages) === String(file.pages))
        || isCutOf(file, copy) || isCutOf(copy, file));
      if (same) (entry.twins[fileItemKey(same)] ??= []).push(file);
      else entry.copies.push(file);
      // Identical copies the catalog already set aside (on other sites) are listed with the copy they repeat.
      if (file.twins?.length) (entry.twins[fileItemKey(same ?? file)] ??= []).push(...file.twins as CatalogFile[]);
      byPaper.set(paper.key, entry);
    }
    const allQuizzes = slots.flatMap(slot => slot.quizzes);
    const quizzes = allQuizzes.filter(quiz => !keepOf.has(quizItemKey(quiz)));
    // Papers checked to differ are split once their quizzes are known: a mark on a quiz is one on its PDF.
    const byName = (list: MatrixPaper[]) => list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const whole = byName([...byPaper.values()]);
    const unmatched = matchQuizzes(whole, quizzes, markedApart);
    const splits = whole.map(paper => splitPaper(paper, markedApart));
    const found = byName(splits.flatMap(split => split.papers));
    matchQuizzes(found, [...unmatched, ...splits.flatMap(split => split.left)], markedApart);
    const apart: Apart = (a, b) => markedApart(a, b) || splits.some(split => split.apart(a, b));
    const marked: MatrixMarked[] = [
      ...allQuizzes.filter(quiz => keepOf.has(quizItemKey(quiz))).map(quiz => ({ key: quizItemKey(quiz), keep: keepOf.get(quizItemKey(quiz))!, quiz })),
      ...all.filter(file => keepOf.has(fileItemKey(file))).map(file => ({ key: fileItemKey(file), keep: keepOf.get(fileItemKey(file))!, file })),
    ];
    const extras = slots.flatMap(slot => slot.extras);
    const status: MatrixStatus = found.some(paper => !paper.quizzes.length) ? "available"
      : found.length || quizzes.length ? "done"
      : slots.some(slot => slot.status === "missing") ? "missing"
      : slots.some(slot => slot.status === "not-held") ? "not-held"
      : !slots.length && (column.round || hasMainRound(folder)) && roundYears.has(`${column.round}|${year}`) ? "missing"
      : "none";
    // A paper held twice, or more quizzes than papers: what is left once the marked copies are set aside.
    // Pairs checked to be different papers no longer count; a new copy or quiz brings the warning back for itself.
    const open = [...found.flatMap(paper => [...undecided(paper.copies.map(fileItemKey), apart), ...undecided(paper.quizzes.map(quizItemKey), apart)]),
      ...quizzes.length > Math.max(1, found.length) ? undecided(quizzes.map(quizItemKey), apart) : []];
    const undecidedPairs = [...new Map(open.map(pair => [pairKey(...pair), pair])).values()];
    const duplicate = undecidedPairs.length > 0;
    const inCell = new Set([...all.map(fileItemKey), ...allQuizzes.map(quizItemKey)]);
    const pairs = (coverage.distinct ?? []).filter(([a, b]) => inCell.has(a) && inCell.has(b));
    if (status === "none" && !extras.length && !marked.length && !pairs.length) continue;
    const key = matrixCellKey(column.round, column.grade, year);
    cells[key] = { key, round: column.round, grade: column.grade, year, status, papers: found, quizzes, extras, duplicate, undecided: undecidedPairs, slots, marked, distinct: pairs };
  }
  return {
    columns: columns.filter(column => years.some(year => cells[matrixCellKey(column.round, column.grade, year)])),
    years: years.filter(year => columns.some(column => cells[matrixCellKey(column.round, column.grade, year)])),
    cells,
    unplaced: { files: papers.filter(file => !file.facts.year || !file.facts.level), quizzes: coverage.unplaced },
    others: catalog.filter(file => !isPaper(file)),
  };
}

/** The table with only the columns `keep` keeps, and the years that still have a cell (one level of a contest). */
export function scopeMatrix(matrix: ContestMatrix, keep: (column: MatrixColumn) => boolean): ContestMatrix {
  const columns = matrix.columns.filter(keep);
  const kept = new Set(columns.map(column => column.key));
  const cells = Object.fromEntries(Object.entries(matrix.cells).filter(([, cell]) => kept.has(`${cell.round}|${cell.grade}`)));
  const years = matrix.years.filter(year => Object.values(cells).some(cell => cell.year === year));
  return { ...matrix, columns, years, cells };
}

/** One paper of a cell as its badge: converted (a quiz, opened in the panel) or not yet (a copy's PDF). */
export interface MatrixBadge {
  item: string; converted: boolean; region?: string; exam?: string; title: string; questions?: number;
  /** A converted quiz's questions reviewed, of how many: every one reviewed is done (green), else blue. */
  review?: { reviewed: number; total: number };
}
/** A converted quiz with a question not reviewed yet. */
export const badgeUnreviewed = (badge: MatrixBadge) => badge.converted && Boolean(badge.review) && badge.review!.reviewed < badge.review!.total;

/**
 * A cell's papers as badges: each quiz made from a paper (green), each paper not converted yet (one badge for its
 * copies), and the quizzes no paper matches. Practice quizzes and copies marked as duplicates get none.
 */
export function matrixBadges(cell: MatrixCell): MatrixBadge[] {
  const exam = (paper: MatrixPaper) => /#(\d+)/.exec(paper.name)?.[1];
  const matched = new Set(cell.papers.flatMap(paper => paper.quizzes));
  // A paper of a round shown inside another says so.
  const titled = (paper: MatrixPaper, title: string) => [title, paper.copies[0]?.facts.paperRound].filter(Boolean).join(" · ");
  const fileName = (file: CatalogFile) => (file.path ?? file.url).split("/").pop() ?? file.url;
  return [
    ...cell.papers.flatMap(paper => paper.quizzes.length
      ? paper.quizzes.map(quiz => ({ item: quizItemKey(quiz), converted: true, region: paper.region || quiz.region || undefined, exam: exam(paper), title: titled(paper, quiz.title), questions: quiz.questionCount, review: quiz.review }))
      : [{ item: fileItemKey(paper.copies[0]), converted: false, region: paper.region, exam: exam(paper), title: titled(paper, paper.copies.map(fileName).join(", ")) }]),
    ...cell.quizzes.filter(quiz => !matched.has(quiz)).map(quiz => ({ item: quizItemKey(quiz), converted: true, region: quiz.region || undefined, title: quiz.title, questions: quiz.questionCount, review: quiz.review })),
    // A further copy still to decide on gets a badge of its own (the first is the paper's badge), so an orange cell
    // always shows what keeps it orange.
    ...cell.papers.flatMap(paper => paper.copies.filter((file, index) => index > 0
      && (cell.undecided ?? []).some(pair => pair.includes(fileItemKey(file))))
      .map(file => ({ item: fileItemKey(file), converted: false, region: paper.region, exam: exam(paper), title: titled(paper, fileName(file)) }))),
  ].map(badge => Object.fromEntries(Object.entries(badge).filter(([, value]) => value !== undefined)) as unknown as MatrixBadge);
}

/** Per status, how many cells; and how many cells have a paper to choose between. */
export function matrixTotals(matrix: ContestMatrix): Record<MatrixStatus, number> & { duplicate: number } {
  const totals = { done: 0, available: 0, missing: 0, "not-held": 0, none: 0, duplicate: 0 };
  for (const cell of Object.values(matrix.cells)) { totals[cell.status] += 1; if (cell.duplicate) totals.duplicate += 1; }
  return totals;
}
