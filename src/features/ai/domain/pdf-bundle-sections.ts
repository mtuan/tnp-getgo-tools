export interface PdfBundleSection {
  id: "nipper" | "minor" | "benjamin" | "cadet" | "junior" | "student";
  label: string;
  prefix: "N" | "M" | "B" | "C" | "J" | "S";
  grades: number[];
  pages: number[];
  questionNumbers: number[];
}

const definitions = [
  { id: "nipper", label: "Nipper", prefix: "N", grades: [1, 2] },
  { id: "minor", label: "Minor", prefix: "M", grades: [3, 4] },
  { id: "benjamin", label: "Benjamin", prefix: "B", grades: [5, 6] },
  { id: "cadet", label: "Cadet", prefix: "C", grades: [7, 8] },
  { id: "junior", label: "Junior", prefix: "J", grades: [9, 10] },
  { id: "student", label: "Student", prefix: "S", grades: [11, 12] },
] as const;

export function detectPdfBundleSections(pages: Array<{ number: number; text?: string }>): PdfBundleSection[] {
  return definitions.flatMap(definition => {
    const expression = () => new RegExp(`(?:^|\\s)${definition.prefix}(\\d+)\\.`, "g");
    const matched = pages.filter(page => expression().test(page.text ?? ""));
    if (!matched.length) return [];
    const questionNumbers = [...new Set(matched.flatMap(page => [...(page.text ?? "").matchAll(expression())]
      .map(match => Number(match[1]))))].sort((left, right) => left - right);
    // A real section numbers its questions C1., C2., ...; a stray "C14." in a question's text is not a section.
    if (questionNumbers.length < 3 || !questionNumbers.includes(1)) return [];
    return [{ ...definition, grades: [...definition.grades], pages: matched.map(page => page.number), questionNumbers }];
  });
}

export function selectPdfBundleSection(sections: PdfBundleSection[], topicId: string, grade: string) {
  const id = topicId.toLowerCase();
  const topicMatch = sections.find(section => id.includes(section.id)
    || section.id === "nipper" && id.includes("pre-ecolier")
    || section.id === "minor" && id.includes("ecolier") && !id.includes("pre-ecolier"));
  if (topicMatch) return topicMatch;
  const grades = [...grade.matchAll(/\d+/g)].map(match => Number(match[0]));
  return sections.find(section => grades.length > 0 && grades.every(value => section.grades.includes(value)));
}
