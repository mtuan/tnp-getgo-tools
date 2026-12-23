import { extractLinks } from "../../source-pdf-sync/domain/source-pdf-sync.js";

const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ndash: "–", mdash: "—" };
const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();

/** A page's readable text, a line per block. */
export function pageText(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/[\r\n]+/g, " ").replace(/<\/?(?:p|div|li|ul|ol|tr|table|section|article|header|footer|h[1-6]|br|dt|dd)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (all, code: string) => fromCode(parseInt(code, 16), all)).replace(/&#(\d+);/g, (all, code: string) => fromCode(Number(code), all))
    .replace(/&([a-z]+);/gi, (all, name: string) => named[name.toLowerCase()] ?? all)
    .split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}
const fromCode = (code: number, fallback: string) => code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : fallback;

const datePattern = /\d{1,2} ?[/.-] ?\d{1,2}|\bthang \d{1,2}\b|\b20[23]\d\b|\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\b/;
/** A countdown or clock changes every day and says nothing new. */
const countdown = /\b(?:con|con lai|only)? ?\d+ (?:ngay|gio|phut|giay|days?|hours?|minutes?)\b(?: (?:nua|left|truoc|ago))/;

/** The lines that hold dates, each with the lines around it: all the AI is shown, and what tells whether a page changed. */
export function datedExcerpt(text: string, limit = 5000): string {
  const lines = text.split("\n").filter(line => !countdown.test(plain(line)));
  const keep = new Set<number>();
  lines.forEach((line, index) => { if (datePattern.test(plain(line))) for (let near = index - 2; near <= index + 1; near += 1) if (lines[near]) keep.add(near); });
  let excerpt = "";
  for (const index of [...keep].sort((a, b) => a - b)) {
    const line = lines[index].slice(0, 600);
    if (excerpt.length + line.length > limit) break;
    excerpt += `${line}\n`;
  }
  return excerpt.trim();
}

const contestAliases: Record<string, string[]> = { "BIG BAY BEI": ["big bay bei", "bbb"] };

/** Links on an organiser's page to its other pages about this contest's season: where a new date is announced. */
export function announcementLinks(html: string, pageUrl: string, contest: string, today: string): string[] {
  const names = contestAliases[contest] ?? [contest.toLowerCase()];
  const years = [today.slice(0, 4), String(Number(today.slice(0, 4)) + 1), `${today.slice(2, 4)}${String(Number(today.slice(2, 4)) + 1)}`];
  const links = extractLinks(html, pageUrl).flatMap(({ href, text }) => {
    const url = new URL(href);
    url.hash = "";
    if (url.protocol !== "https:" || url.hostname !== new URL(pageUrl).hostname || url.toString() === pageUrl || /\.(?:pdf|jpe?g|png|docx?|zip)$/i.test(url.pathname)) return [];
    const words = plain(`${text} ${decodeURIComponentSafe(url.pathname)}`).replace(/[^a-z0-9]+/g, " ");
    return names.some(name => new RegExp(`\\b${name}`).test(words)) && years.some(year => words.includes(year)) ? [url.toString()] : [];
  });
  return [...new Set(links)];
}
const decodeURIComponentSafe = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };
