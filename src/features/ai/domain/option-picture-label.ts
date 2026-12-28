const pictureWords = "hình|tranh|ảnh|figure|fig|picture|image|shape|diagram";

/** "Hình A" or "Figure (A)" on option A: it only names a picture printed elsewhere, so it has no content of its own. */
export const isOptionPictureLabel = (text: string, key: string) =>
  new RegExp(`^(?:${pictureWords})\\.?\\s*(.+)$`, "iu").exec(text.normalize("NFC").trim())?.[1].replace(/[().]/g, "").trim() === key;

/** Text of an option that says nothing more than its own letter or the name of its picture. */
export const isBareOptionLabel = (text: string, key: string) =>
  text.replace(/[().]/g, "") === key || isOptionPictureLabel(text, key);

/**
 * True when the option regions split a picture that holds all options: each lies in the picture, none covers another,
 * and no large part of the picture is left out unless it has a region of its own. Boxes are [left, top, right, bottom].
 */
export function splitsOptionSheet(sheet: number[], options: number[][], hasBody: boolean) {
  const [left, top, right, bottom] = sheet;
  const width = right - left, height = bottom - top;
  if (options.length < 2 || width <= 0 || height <= 0) return false;
  const inside = options.every(([x0, y0, x1, y1]) => x1 > x0 && y1 > y0
    && (x0 + x1) / 2 > left && (x0 + x1) / 2 < right && (y0 + y1) / 2 > top && (y0 + y1) / 2 < bottom);
  const apart = options.every((a, index) => options.slice(index + 1).every(b =>
    Math.min(a[2], b[2]) - Math.max(a[0], b[0]) <= 1 || Math.min(a[3], b[3]) - Math.max(a[1], b[1]) <= 1));
  const unused = Math.max(
    (Math.min(...options.map(box => box[0])) - left) / width, (right - Math.max(...options.map(box => box[2]))) / width,
    (Math.min(...options.map(box => box[1])) - top) / height, (bottom - Math.max(...options.map(box => box[3]))) / height);
  return inside && apart && (hasBody || unused <= 0.35);
}
