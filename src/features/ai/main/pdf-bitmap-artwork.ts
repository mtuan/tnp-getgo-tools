type PositionedElement = {
  id: string;
  type: string;
  text?: string;
  asset?: string;
  role?: string;
  derivedFrom?: string[];
  bbox?: number[];
};

type QuestionArtwork = { text: string; textVi: string; elementIds: string[]; choices: string[]; figures: string[][] };

const labelPattern = /^\s*\(([A-Z])\)\s*$/;

function optionLabels(text: PositionedElement[]) {
  return text.flatMap(element => {
    const box = element.bbox!;
    let match = labelPattern.exec(element.text ?? "");
    if (!match && /^\s*\([A-Z]\s*$/.test(element.text ?? "")) {
      const closing = text.filter(candidate => /^\s*\)\s*$/.test(candidate.text ?? "")
        && Math.abs(candidate.bbox![0] - box[2]) <= 2 && Math.abs(candidate.bbox![1] - box[1]) <= 0.75);
      if (closing.length === 1) {
        match = labelPattern.exec((element.text ?? "") + closing[0].text);
        if (match) return [{ index: match[1].charCodeAt(0) - 65, box: [...box.slice(0, 2), closing[0].bbox![2], box[3]] }];
      }
    }
    return match ? [{ index: match[1].charCodeAt(0) - 65, box }] : [];
  });
}

export function recoverPdfBitmapArtwork<T extends QuestionArtwork>(
  rows: T[], pages: Array<{ elements: PositionedElement[] }>,
) {
  const owners = new Map(rows.flatMap(row => row.elementIds.map(id => [id, row] as const)));
  let merged = 0;
  let choices = 0;
  for (const page of pages) {
    const pageElements = new Map(page.elements.map(element => [element.id, element]));
    for (const row of rows) {
      const mapped = row.elementIds.flatMap(id => {
        const element = pageElements.get(id);
        return element?.bbox?.length === 4 ? [element] : [];
      });
      const text = mapped.filter(element => element.type === "text" && element.text?.trim());
      if (!text.length) continue;
      const top = Math.min(...text.map(element => element.bbox![1]));
      const bottom = Math.max(...text.map(element => element.bbox![3]));
      const completeArtwork = (element: PositionedElement) =>
        Boolean(element.derivedFrom?.length) && element.role !== "bitmap-group";
      const bitmaps = page.elements.filter(element => element.type === "image" && element.asset
        && (!element.role || element.role === "bitmap-group" || element.role === "composite-figure")
        && element.bbox?.length === 4 && element.bbox[1] >= top && element.bbox[3] <= bottom + 2
        && (!owners.has(element.id) || owners.get(element.id) === row));
      bitmaps.sort((left, right) => left.bbox![0] - right.bbox![0]);
      const groups: PositionedElement[][] = [];
      for (const bitmap of bitmaps) {
        const [left, y0, , y1] = bitmap.bbox!;
        const adjacent = groups.filter(group => {
          const last = group.at(-1)!;
          if (completeArtwork(bitmap) || completeArtwork(last)) return false;
          const [, top, right, bottom] = last.bbox!;
          return Math.abs(left - right) <= 1 && Math.abs(top - y0) <= 0.75 && Math.abs(bottom - y1) <= 0.75;
        });
        if (adjacent.length === 1) adjacent[0].push(bitmap);
        else groups.push([bitmap]);
      }

      const labels = optionLabels(text);
      const candidates = groups.map(group => {
        const [left, top, , bottom] = group[0].bbox!;
        const right = Math.max(...group.map(element => element.bbox![2]));
        return labels.filter(({ box }) => {
          const beside = Math.abs(left - box[2]) <= 2 && top < box[1]
            && Math.abs(bottom - (box[1] + box[3]) / 2) <= 7;
          const center = (box[0] + box[2]) / 2;
          const below = box[1] >= bottom && box[1] - bottom <= 6
            && Math.abs(center - (left + right) / 2) <= (right - left) * 0.35;
          return beside || below;
        });
      });
      for (const [groupIndex, group] of groups.entries()) {
        const ids = group.map(element => element.id);
        const possible = candidates[groupIndex];
        if (possible.length > 1) continue;
        const optionIndex = possible[0]?.index;
        if (optionIndex !== undefined && (
          candidates.filter(options => options.some(option => option.index === optionIndex)).length !== 1
          || optionIndex >= row.choices.length
          || (row.choices[optionIndex]?.trim() && !ids.some(id => row.choices[optionIndex] === `image:${id}`))
        )) continue;
        if (optionIndex === undefined && (!ids.some(id => owners.get(id) === row) || group.length < 2))
          continue;

        // Keep an anchor already used by a choice or inline image.
        const anchor = ids.find(id => row.choices.includes(`image:${id}`))
          ?? ids.find(id => [row.text, row.textVi].some(text => text.includes(`image:${id}`)))
          ?? ids.find(id => owners.get(id) === row) ?? ids[0];
        if (ids.some(id => row.figures.some(figure => figure.includes(id) && (ids.length > 1 || figure.length > 1)))) continue;
        const otherChoiceUsesGroup = row.choices.some((choice, index) =>
          index !== optionIndex && ids.some(id => choice === `image:${id}`));
        if (otherChoiceUsesGroup) continue;

        if (group.length > 1) {
          row.figures.push([anchor, ...ids.filter(id => id !== anchor)]);
          merged++;
        }
        if (optionIndex !== undefined && row.choices[optionIndex] !== `image:${anchor}`) {
          row.choices[optionIndex] = `image:${anchor}`;
          choices++;
        }
        for (const id of ids) {
          if (!row.elementIds.includes(id)) row.elementIds.push(id);
          owners.set(id, row);
        }
      }
    }
  }
  return { merged, choices };
}
