/**
 * What a source PDF says about itself, for files whose name does not tell the contest, year, level or round, and
 * for compilations that hold several exams. Pages are read once (see source-pdf-contents) and kept as their first
 * lines and the lines where an exam starts: "ĐỀ SỐ 01:" followed by "2018 Preliminary National Examinations (Pre-NE)".
 */

/** Bumped when `summarizePage` changes, so PDFs read before are read again. */
export const pdfSummaryVersion = 4;
/**
 * Summaries of an older version that are still good: version 3 lacked the answer-key mark and kept only three
 * head lines, which matters only for a PDF that holds several exams.
 */
export const usablePdfSummary = (contents: PdfContents) => contents.version === pdfSummaryVersion
  || (contents.version === 3 && contents.pages.reduce((count, page) => count + page.starts.length, 0) < 2);

/**
 * A version 3 summary brought up to date for showing, until Read PDFs reads it again: a page whose kept lines
 * hold an answer key's heading is marked as one (a heading below the third line was not kept, so it can be missed).
 */
export function upgradedPdfSummary<T extends PdfContents>(contents: T): T {
  if (contents.version !== 3) return contents;
  // Where a running header filled the three lines kept, an exam heading met again word for word ("ĐỀ SỐ 1: Đề thi
  // Vòng loại quốc gia Năm học 2020 -") starts the answer key, which goes through the exams once more.
  const seen = new Set<string>();
  // Its first line only, and one that says more than the number: "ĐỀ SỐ 1" alone starts each section.
  const repeats = (page: PdfPageSummary) => page.starts.some(start => {
    const heading = plain(start[0] ?? "");
    const again = seen.has(heading) && heading.replace(examStart, "").replace(/^[\s:.\-–]+/, "").length >= 8;
    seen.add(heading);
    return again;
  });
  const marked = contents.pages.map(page => page.answers || [...page.head, ...page.starts.flat()].some(line => answerHeading.test(plain(line))) || repeats(page));
  // A key of a page per exam may start a section earlier, with a heading worded apart from the exam's: from an
  // "ĐỀ SỐ 1" through one exam start on each page up to the repeat.
  const first = marked.findIndex((answers, index) => answers && contents.pages[index].starts.length);
  if (first > 0) {
    let from = first;
    for (let index = first - 1; index >= 0; index -= 1) {
      const page = contents.pages[index];
      if (page.starts.length !== 1 || page.page !== contents.pages[index + 1].page - 1) break;
      if (Number(/\d+/.exec(plain(page.starts[0][0]).match(examStart)?.[0] ?? "")?.[0]) === 1) { from = index; break; }
    }
    if (from < first - 1) marked[from] = true;
  }
  return { ...contents, version: pdfSummaryVersion, upgraded: true, pages: contents.pages.map((page, index) => marked[index] && !page.answers ? { ...page, answers: true as const } : page) };
}

/**
 * The text a page keeps: its first lines, and each exam start with the lines after it. The first page also keeps
 * `banner`, its top read as an image: a title drawn as a picture ("2018 Preliminary National Examinations (Pre-NE)"
 * on ITMC papers) is not in the text layer.
 */
export interface PdfPageSummary {
  page: number;
  /** Its first lines (six; three before version 4), a running header included. */
  head: string[];
  starts: string[][];
  banner?: string;
  /** The page opens an answer key ("ĐÁP ÁN THAM KHẢO", "Answer key"): exams from here on are answers. */
  answers?: true;
}

/**
 * `partial`: only the first pages were read, enough for the title (a file of no known contest). `upgraded`: an older
 * summary brought up to date for showing, less exact than a new read.
 */
export interface PdfContents { pageCount: number; pages: PdfPageSummary[]; ocr?: boolean; partial?: boolean; version?: number; upgraded?: true }

/** One exam inside a PDF: its pages (first and last, both inclusive) and the heading that names it. */
export interface PdfExam { pages: [number, number]; heading: string }

export interface PdfOutline {
  /** The document's own title: its first page's first lines ("Tổng hợp đề thi kỳ thi IKMC khối 1-2 các năm"). */
  title: string;
  /** Two or more exams, or none when the PDF is one paper. */
  exams: PdfExam[];
}

const plain = (line: string) => line.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/\s+/g, " ").trim();

/** "ĐỀ SỐ 01:", "Đề thi số 2", "EXAM 3", "Test 4". */
const examStart = /^(?:de(?: thi)? so|exam|test|paper|de) ?0*\d{1,3}\b/;
/** A question's or section's first line ends the heading: "1.", "Q1.", "Câu 1:", "Part I", "For question 1 – 12". */
const questionLine = /^(?:q ?\d+|cau ?\d+|\d{1,2} ?[.):]|part\b|phan\b|section\b|for questions?\b)/;
/** An answer key's heading, a line of its own: "ĐÁP ÁN THAM KHẢO", "Đáp án", "Answer key", "Answers". */
const answerHeading = /^(?:dap an(?: tham khao| chi tiet| va loi giai)?|answer keys?|answers?|solutions?|huong dan giai|loi giai(?: chi tiet)?)\s*:?$/;
/** A table of contents line: "ĐỀ SỐ 01: ........ 3". */
const contentsLine = /\.{4,}|…{2,}/;

/** The heading lines that follow an exam start, up to the first question or section. */
function headingAfter(lines: string[], index: number): string[] {
  const heading = [lines[index]];
  for (const line of lines.slice(index + 1, index + 3)) {
    if (questionLine.test(plain(line))) break;
    heading.push(line);
  }
  return heading;
}

/** A page's text reduced to what the outline needs: its first three lines and each exam start with its heading. */
export function summarizePage(page: number, text: string, bannerText = ""): PdfPageSummary {
  const lines = text.split(/\r?\n/).map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  const starts = lines.flatMap((line, index) => examStart.test(plain(line)) && !contentsLine.test(line) ? [headingAfter(lines, index)] : []);
  // Words of the banner only: the logos around a title read as stray letters.
  const banner = bannerText.split(/\r?\n/).map(line => line.replace(/\s+/g, " ").trim()).filter(line => /[A-Za-zÀ-ỹ]{3}/.test(line)).join(" ").slice(0, 300);
  // A page that starts three or more exams is a table of contents ("Đề01 Đề02 Đề03 …"), not exams.
  const answers = lines.some(line => answerHeading.test(plain(line)));
  return { page, head: lines.slice(0, 6), starts: starts.length >= 3 ? [] : starts, ...(banner ? { banner } : {}), ...(answers ? { answers: true as const } : {}) };
}

/** The exams of a PDF: each starts at the page that names it and ends where the next one starts. */
export function pdfOutline(contents: PdfContents): PdfOutline {
  // The title stops at the first exam's start; page numbers are left out.
  const head = contents.pages[0]?.head.slice(0, 3) ?? [];
  const firstStart = head.findIndex(line => examStart.test(plain(line)));
  const written = (firstStart < 0 ? head : head.slice(0, firstStart)).filter(line => !/^\d+$/.test(line)).join(" ");
  // A title drawn as a picture comes first; the text layer's lines follow it.
  const title = [contents.pages[0]?.banner, written].filter(Boolean).join(" · ");
  // A running header (the contest's name on every page) and page numbers are not the page's own text.
  const counts = new Map<string, number>();
  for (const page of contents.pages) for (const line of new Set(page.head)) counts.set(line, (counts.get(line) ?? 0) + 1);
  const running = (line: string) => /^\d+$/.test(line) || (contents.pages.length >= 4 && (counts.get(line) ?? 0) >= contents.pages.length * 0.6);
  // An answer key ("ĐÁP ÁN") at the back repeats the exams' headings: those are answers, not more exams.
  const answersFrom = contents.pages.find(page => page.answers && page.page > (contents.pages.find(first => first.starts.length)?.page ?? Infinity))?.page;
  // An exam that starts below other text shares its first page with the exam before it.
  const starts = contents.pages.filter(page => !answersFrom || page.page < answersFrom).flatMap(page => page.starts.map(heading => ({
    page: page.page, heading: heading.join(" "),
    // A head of the running header only (three lines kept before version 4) shows nothing above the heading.
    atTop: page.head.slice(0, 3).includes(heading[0]) || page.head.find(line => !running(line)) === heading[0] || page.head.every(running),
  })));
  const end = answersFrom ? answersFrom - 1 : contents.pageCount;
  if (starts.length < 2) return { title: starts[0] ? `${title} ${starts[0].heading}`.trim() : title, exams: [] };
  const exams = starts.map((start, index): PdfExam => {
    const next = starts[index + 1];
    const last = !next ? Math.max(start.page, end) : next.atTop ? Math.max(start.page, next.page - 1) : next.page;
    return { pages: [start.page, last], heading: start.heading };
  });
  return { title, exams };
}
