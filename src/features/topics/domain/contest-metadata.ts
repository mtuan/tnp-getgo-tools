import type { TextContentIcon } from "../../../shared/domain/content-icon.js";
import { contestRounds } from "./contest-rounds.js";

type Text = { en: string; vi: string };
type Subject = "mathematics" | "english" | "science";

/** What a well-known contest is called, in both languages. Its rounds' names are in contest-rounds. */
export interface ContestMetadata {
  name: Text;
  subject: Subject;
  icon: Pick<TextContentIcon, "text" | "theme">;
  website?: string;
  /** The round IDs students' data uses, by contest-rounds key; absent for a contest with one unnamed round ("main"). */
  roundIds?: Record<string, string>;
}

const fermatRounds = { "Pre-NE": "pr", Heat: "hr", Final: "fr" };

/** Names as the organisers write them; where an organiser gives no Vietnamese name, the one Vietnamese sites use. */
const contests: Record<string, ContestMetadata> = {
  IKMC: { name: { en: "International Kangaroo Mathematics Contest", vi: "Kỳ thi Toán Quốc tế Kangaroo" }, subject: "mathematics", icon: { text: "IKMC", theme: "amber" }, website: "https://www.kangaroo-math.vn/" },
  IKSC: { name: { en: "International Kangaroo Science Contest", vi: "Kỳ thi Khoa học Quốc tế Kangaroo" }, subject: "science", icon: { text: "IKSC", theme: "amber" }, website: "https://www.iksc.vn/" },
  IKLC: { name: { en: "International Kangaroo Linguistic Contest", vi: "Kỳ thi Tiếng Anh Quốc tế Kangaroo" }, subject: "english", icon: { text: "IKLC", theme: "amber" }, website: "https://www.iklc.vn/" },
  TIMO: { name: { en: "Thailand International Mathematical Olympiad", vi: "Olympic Toán học Quốc tế Thái Lan" }, subject: "mathematics", icon: { text: "TIMO", theme: "red" }, website: "https://olympic.fermat.edu.vn/", roundIds: fermatRounds },
  HKIMO: { name: { en: "Hong Kong International Mathematical Olympiad", vi: "Olympic Toán học Quốc tế Hồng Kông" }, subject: "mathematics", icon: { text: "HK-IMO", theme: "rose" }, website: "https://olympic.fermat.edu.vn/", roundIds: fermatRounds },
  ITMC: { name: { en: "International Talent Mathematics Contest", vi: "Kỳ thi Tìm kiếm Tài năng Toán học Quốc tế" }, subject: "mathematics", icon: { text: "ITMC", theme: "blue" }, website: "https://itmc.vn/", roundIds: { "": "r1", Final: "fr" } },
  SEAMO: { name: { en: "Southeast Asian Mathematical Olympiad", vi: "Kỳ thi Olympic Toán học Đông Nam Á" }, subject: "mathematics", icon: { text: "SEA-MO", theme: "indigo" }, website: "https://seamo-official.org/", roundIds: { "": "seamo", "SEAMO X": "seamox" } },
  ASMO: { name: { en: "Asian Science and Mathematics Olympiad", vi: "Kỳ thi Olympic Quốc tế Khoa học, Toán & Tiếng Anh" }, subject: "mathematics", icon: { text: "ASMO", theme: "emerald" }, website: "https://www.asmo.edu.vn/" },
  // No organiser's page gives a Vietnamese name for SASMO and AMC.
  SASMO: { name: { en: "Singapore and Asian Schools Math Olympiad", vi: "Olympic Toán học Singapore và Châu Á" }, subject: "mathematics", icon: { text: "SAS-MO", theme: "teal" } },
  AMC: { name: { en: "Australian Mathematics Competition", vi: "Kỳ thi Toán học Úc" }, subject: "mathematics", icon: { text: "AMC", theme: "cyan" }, website: "https://www.amt.edu.au/" },
  // Contests with source files only, no topics yet. FMO's and Big Bay Bei's names are as their papers head them.
  IMAS: { name: { en: "International Mathematics Assessments for Schools", vi: "Kỳ thi Đánh giá Năng lực Tư duy Toán học Quốc tế" }, subject: "mathematics", icon: { text: "IMAS", theme: "blue" }, website: "https://imas.ieg.vn/", roundIds: { "": "r1", "Round 2": "r2" } },
  FMO: { name: { en: "Fermat Mathematical Olympiad", vi: "Kỳ thi Olympic Toán học Quốc tế FMO" }, subject: "mathematics", icon: { text: "FMO", theme: "red" }, website: "https://olympic.fermat.edu.vn/", roundIds: fermatRounds },
  "BIG BAY BEI": { name: { en: "Mathematical Olympiad Big Bay Bei", vi: "Kỳ thi Olympic Toán học Quốc tế BBB (Big Bay Bei)" }, subject: "mathematics", icon: { text: "BBB", theme: "indigo" }, website: "https://olympic.fermat.edu.vn/", roundIds: fermatRounds },
  // No organiser's page gives a Vietnamese name for AMO.
  AMO: { name: { en: "American Mathematics Olympiad", vi: "Olympic Toán học Hoa Kỳ" }, subject: "mathematics", icon: { text: "AMO", theme: "blue" } },
  VIOLYMPIC: { name: { en: "ViOlympic", vi: "ViOlympic" }, subject: "mathematics", icon: { text: "VIO", theme: "amber" }, website: "https://violympic.vn/" },
};

export const contestMetadata = (contest: string): ContestMetadata | undefined => contests[contest.trim().toUpperCase()];

const kangarooLevels: Record<string, { name: string; grades: number[] }> = {
  "pre-ecolier": { name: "Pre-Ecolier", grades: [1, 2] }, ecolier: { name: "Ecolier", grades: [3, 4] }, benjamin: { name: "Benjamin", grades: [5, 6] },
  cadet: { name: "Cadet", grades: [7, 8] }, junior: { name: "Junior", grades: [9, 10] }, student: { name: "Student", grades: [11, 12] },
};

/** A level slug's name and school grades: "grade-3-4", "benjamin", "k", "ss" or SEAMO's "paper-a". */
export function levelMetadata(level: string): { name: Text; grades: number[] } {
  const kangaroo = kangarooLevels[level];
  if (kangaroo) return { name: { en: kangaroo.name, vi: kangaroo.name }, grades: kangaroo.grades };
  const paper = /^paper-([a-f])$/.exec(level)?.[1];
  if (paper) {
    const first = (paper.charCodeAt(0) - 97) * 2 + 1;
    return { name: { en: `PAPER ${paper.toUpperCase()}`, vi: `ĐỀ ${paper.toUpperCase()}` }, grades: [first, first + 1] };
  }
  const grade = /^(?:grade-)?(\d{1,2})(?:-(\d{1,2}))?$/.exec(level);
  if (grade) {
    const from = Number(grade[1]);
    const to = Number(grade[2] ?? from);
    const range = to > from ? `${from}-${to}` : String(from);
    return { name: { en: `${to > from ? "Grades" : "Grade"} ${range}`, vi: `Lớp ${range}` }, grades: Array.from({ length: Math.max(to - from, 0) + 1 }, (_, index) => from + index) };
  }
  if (level === "k") return { name: { en: "Kindergarten", vi: "Mầm non" }, grades: [0] };
  if (level === "ss") return { name: { en: "Senior Secondary", vi: "THPT" }, grades: [10, 11, 12] };
  const name = level.split(/[-_\s]+/).filter(Boolean).map(word => word[0].toUpperCase() + word.slice(1)).join(" ");
  return { name: { en: name, vi: name }, grades: [] };
}

/** A round as topics keep it: its ID and its name in both languages. */
export function roundMetadata(contest: string, round: string): { id: string; title: Text } {
  const slug = round.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const standard = contestRounds(contest).find(item => item.key === round)?.name;
  return {
    id: contestMetadata(contest)?.roundIds?.[round] ?? (slug || "main"),
    title: standard ? { ...standard } : round ? { en: round, vi: round } : { en: "Main Round", vi: "Vòng chính" },
  };
}

/** Search tags: every word of the names, then what the topic is. */
export const contestTags = (title: Text, subject: string): string[] =>
  [...new Set([...`${title.en} ${title.vi}`.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean), subject, "competition", "practice"])];

/**
 * A contest topic's own metadata, made from its contest, round and level and never copied from another contest's
 * topic. A round without a name of its own is left out of the title. `separator` goes between the title's parts.
 */
export function contestTopicMetadata(contest: string, round: string, level: string | undefined, separator = " · ") {
  const code = contest.trim().toUpperCase();
  const known = contestMetadata(code);
  const subject: string = known?.subject ?? "mathematics";
  const roundInfo = roundMetadata(code, round);
  const namedRound = Boolean(round) || contestRounds(code).some(item => item.key === "" && item.name);
  const levelInfo = level ? levelMetadata(level) : undefined;
  const titleIn = (language: "en" | "vi") => [code, ...(namedRound ? [roundInfo.title[language]] : []), ...(levelInfo ? [levelInfo.name[language]] : [])]
    .join(namedRound ? separator : " ");
  const title: Text = { en: titleIn("en"), vi: titleIn("vi") };
  const description: Text = known ? { ...known.name } : { en: "", vi: "" };
  return {
    icon: { type: "text" as const, ...(known?.icon ?? { text: code.replace(/[^A-Z0-9]/g, "").slice(0, 4), theme: "violet" as const }) },
    contestId: code.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    title, description, subject, subjects: [subject],
    grades: levelInfo?.grades ?? [],
    rounds: [roundInfo],
    gradeGroups: levelInfo && level ? [{ id: /^\d/.test(level) ? `grade-${level}` : level, title: levelInfo.name, grades: levelInfo.grades }] : [],
    marketplace: {
      shortDescription: description.en,
      fullDescription: [description.en && `${description.en}.`, "Explore official-style practice materials, structured quiz collections, and progress-focused learning activities."].filter(Boolean).join(" "),
      subjects: [subject],
      tags: contestTags(title, subject),
      learningObjectives: [
        subject === "english" ? { en: "Develop English language skills", vi: "Phát triển kỹ năng tiếng Anh" }
          : subject === "science" ? { en: "Develop scientific reasoning", vi: "Phát triển tư duy khoa học" }
            : { en: "Develop mathematical reasoning", vi: "Phát triển tư duy toán học" },
        { en: "Practice competition question formats", vi: "Luyện tập các dạng câu hỏi thi đấu" },
        { en: "Track improvement over time", vi: "Theo dõi sự tiến bộ theo thời gian" },
      ],
    },
  };
}
