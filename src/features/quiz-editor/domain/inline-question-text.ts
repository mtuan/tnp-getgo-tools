import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";

function promptImageReferences(value: unknown): string[] {
  return Array.isArray(value) ? value.flatMap(inlineImageAssetReferences) : inlineImageAssetReferences(value);
}

/** Move figures removed from the prompt into its gallery, keeping their original references and sizing. */
export function editInlineQuestionText(
  record: ContestQuizQuestionRecord,
  language: "en" | "vi",
  value: string,
): ContestQuizQuestionRecord {
  const field = language === "en" ? "text_en" : "text_vn";
  const updated = { ...record, [field]: value };
  const previous = promptImageReferences(record[field]);
  if (!previous.length) return updated;

  const gallery = Array.isArray(record.image_datas) ? record.image_datas : [];
  const attached = new Set([
    ...gallery.filter((image): image is string => typeof image === "string"),
    ...promptImageReferences(updated.text_en),
    ...promptImageReferences(updated.text_vn),
  ].map(imageAssetPath));
  const retained = previous.filter(reference => {
    const path = imageAssetPath(reference);
    if (!path || attached.has(path)) return false;
    attached.add(path);
    return true;
  });
  return retained.length ? { ...updated, image_datas: [...gallery, ...retained] } : updated;
}
