/**
 * What a source PDF says about itself, for files whose name does not tell the contest, year, level or round, and
 * for compilations that hold several exams. Pages are read once (see source-pdf-contents) and kept as their first
 * lines and the lines where an exam starts: "ĐỀ SỐ 01:" followed by "2018 Preliminary National Examinations (Pre-NE)".
 */

/** Bumped when `summarizePage` changes, so PDFs read before are read again. */
export const pdfSummaryVersion = 3;

/**
 * The text a page keeps: its first lines, and each exam start with the lines after it. The first page also keeps
 * `banner`, its top read as an image: a title drawn as a picture ("2018 Preliminary National Examinations (Pre-NE)"
 * on ITMC papers) is not in the text layer.
 */
export interface PdfPageSummary { page: number; head: string[]; starts: string[][]; banner?: string }

/** `partial`: only the first pages were read, enough for the title (a file of no known contest). */
export interface PdfContents { pageCount: number; pages: PdfPageSummary[]; ocr?: boolean; partial?: boolean; version?: number }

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
  return { page, head: lines.slice(0, 3), starts: starts.length >= 3 ? [] : starts, ...(banner ? { banner } : {}) };
}

/** The exams of a PDF: each starts at the page that names it and ends where the next one starts. */
export function pdfOutline(contents: PdfContents): PdfOutline {
  // The title stops at the first exam's start; page numbers are left out.
  const head = contents.pages[0]?.head ?? [];
  const firstStart = head.findIndex(line => examStart.test(plain(line)));
  const written = (firstStart < 0 ? head : head.slice(0, firstStart)).filter(line => !/^\d+$/.test(line)).join(" ");
  // A title drawn as a picture comes first; the text layer's lines follow it.
  const title = [contents.pages[0]?.banner, written].filter(Boolean).join(" · ");
  // An exam that starts below other text shares its first page with the exam before it.
  const starts = contents.pages.flatMap(page => page.starts.map(heading => ({
    page: page.page, heading: heading.join(" "), atTop: page.head.includes(heading[0]),
  })));
  if (starts.length < 2) return { title: starts[0] ? `${title} ${starts[0].heading}`.trim() : title, exams: [] };
  const exams = starts.map((start, index): PdfExam => {
    const next = starts[index + 1];
    const last = !next ? contents.pageCount : next.atTop ? Math.max(start.page, next.page - 1) : next.page;
    return { pages: [start.page, last], heading: start.heading };
  });
  return { title, exams };
}
