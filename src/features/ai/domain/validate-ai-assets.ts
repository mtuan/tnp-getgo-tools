/** Validate generated content at the provider boundary, including generated source strings. */
export function validateAiAssetFormat(value: unknown): void {
  const visit = (item: unknown, location: string): void => {
    if (typeof item === "string") {
      if (/\[\s*inline\s+asset\s*:/i.test(item))
        throw new Error(`AI returned an unresolved inline-image placeholder at ${location}. Render and register the source artwork first, then use ![label](asset:filename.png).`);
      if (/!\[[^\]]*\]\(\s*(?:p\d+-(?:drawing|image|text)-|(?:drawing|image):)/i.test(item))
        throw new Error(`AI returned a PDF element ID instead of an image asset at ${location}.`);
      if (/!\[[^\]]*\]\(asset:\s*\)/i.test(item))
        throw new Error(`AI returned an empty inline image reference at ${location}.`);
    } else if (Array.isArray(item)) item.forEach((child, index) => visit(child, `${location}[${index}]`));
    else if (item && typeof item === "object")
      for (const [key, child] of Object.entries(item)) {
        if (["aiResponse", "request", "logs", "sourceContent"].includes(key)) continue;
        visit(child, `${location}.${key}`);
      }
  };
  visit(value, "result");
}
