# Import papers and extract images

Module of the `getgo-ai` skill: read it with `SKILL.md` (the core rules). It covers importing PDF and photo papers, mapping and extracting figures, repairing images, and finding shared contexts.

Create reviewable GetGo content from a PDF without treating page screenshots as source assets. In a GetGo Tools request the extraction is already done and supplied: apply the transcription, figure and image rules to what you are given, and skip the "Working on files by hand" steps that need commands or files the request does not allow.

## Import whatever is possible

Import everything that can be read, and show a warning for anything missing or failed. A missing picture, an unreadable question, a failed AI request or an unsolved answer never blocks the rest of the paper. Keep the question as a draft, say what is missing in its feedback note, and name it in the job's result, so an incomplete import never looks like a clean one. Stop only when nothing usable can be saved: a wrong or unreadable PDF, no questions found, or a cancelled job.

## Working on files by hand

1. Read the repository `AGENTS.md` before changing content.
2. Locate the target topic and inspect its `topic.json`, representative quizzes, question schemas, ordering, language, grade, and status conventions.
3. Run the repository source extractor from `tnp-getgo-quizzes`:

   ```bash
   npm run extract:pdf -- <source.pdf> <quiz-directory>/source-extract
   ```

4. Inspect `source-extract/document.json`. It is the source for page text (checked against the page picture, see "The page picture decides"), positioned text lines, embedded images, vector bounding boxes, and hashes. Full vector commands are retained compactly in `source-extract/drawings.json.gz` and referenced by manifest index.
5. For a tiled scan, use the reconstructed `scanned-page` image for transcription and page provenance. Map tight artwork regions for body figures and individual choices. The scan renderer creates those crops from the PDF, so neither scan strips nor whole pages belong in quiz image fields. Transcribe question wording and choices verbatim. Do not summarize, simplify, modernize, or silently correct the source. Put interpretation and derived mathematics only in answers or explanations.
6. Prefer original embedded image assets from `source-extract/assets/`. Copy the matching source image into the quiz `assets/` directory without resizing, recompressing, or page cropping. Verify the copied file hash equals the extracted element hash.
7. The source extractor pre-renders confidently isolated vector figures as image elements. Prefer mapping those existing image IDs directly to the question or choice and retain their `derivedFrom` provenance. For remaining figures that require grouping, do not use a page screenshot or manually guessed crop when an embedded image element exists. For a genuine vector-only figure, preserve all drawing element IDs first; render a figure only from the union of those verified vector bounds, with explicit padding and no unrelated text. In automated imports, return a separate figure group per body figure or image choice, listing a drawing ID first and including every visible label that belongs to the figure (including numbers and question marks). For mixed artwork, include any mapped bitmap layers that form part of the figure in the same group. Keep an embedded bitmap that already contains the complete figure as its own asset. A body picture is often printed as several separate embedded bitmaps (icons, animals, objects or tiles, touching or not) with drawn frames, lines and labels between them; that is one figure. Return every bitmap, drawing and label ID of it together in one figure group so it is saved as one image, exactly as `/combine-question-image` would produce: the tight union of its artwork with relative positions, spacing and labels kept. Split body artwork into separate figures only where a line of question prose sits between the parts, or where a figure is printed inside a sentence. Never list the pieces of one picture as separate body images. The repository figure renderer uses those IDs to save a PNG, retain the original drawing IDs as provenance, and flag ambiguous or overlapping regions for review.
8. Create `source-extract/question-map.json`, mapping every question ID to all source element IDs that belong to it, including choices and images. Then link the provenance:

   ```bash
   node tools/pdf-source-extractor/link-questions.mjs <quiz-directory> <question-map.json>
   ```

9. Every `qN.json` must contain `sourceContent` with the extraction manifest path, source pages, raw extracted text, and selected raw elements. This metadata is authoring provenance and must remain excluded from published runtime payloads.
10. Keep `source.pdf`, `source-extract/document.json`, `source-extract/question-map.json`, and extracted source assets with the quiz so later repairs can be reproduced.

Read [references/source-content.md](source-content.md) when creating or debugging mappings.

## Quiz icon

A new quiz gets a text icon like the other quizzes: the year from its title (or its ID; never the default year field), plus a country flag and region badge when the title or ID names one (Euro gives the EU flag and Euro badge; Inter, Canada, USA, Singapore and so on likewise), in the theme most quizzes in the same folder use, else the topic's. Tools sets it on PDF import from the same rules as `npm run update:v3-quiz-icons`; when creating a quiz by hand, follow them too. Never leave a dated paper without an icon.

## Image extraction quality

The goal is every figure complete, correct and in the right place: body figures, inline figures, picture choices and choices that mix text and images.

- **Complete:** a body figure includes every layer that belongs to it: bitmap, vector drawing paths, overlays (small animals, symbols, marks) and the labels inside it (numbers, letters, question marks). A bitmap can be only the background of a composite figure; check overlapping drawing elements before reusing it.
- **Tight and clean:** crop to the union of the figure's verified source bounds. Exclude the question number, prose, printed choice markers such as (A) or B., neighbouring questions and other choices' artwork. Keep labels that belong to the diagram. Remove confirmed stray marks left by extraction without removing meaningful content; never redraw.
- **No page watermark:** a publisher's watermark (such as a pale logo across the middle of every page) is not part of any figure. The extraction scripts leave it out of every crop they render, so crop with them. Before cropping in any other way, run `python3 tools/pdf-source-extractor/watermark.py <source.pdf> <clean-copy.pdf>` from the quiz repository, crop the clean copy and delete it afterwards. An existing asset that shows the watermark is not a complete, exact extraction: extract it again. Never use an element marked `pageWatermark`, never erase a watermark by colour, and keep real repeated content such as a diagram shared by several questions. When the mark cannot be separated (the tool prints `"remaining": true`, or a scan has it in the picture), keep the drawing intact and say in the reply which images still show it.
- **One logical figure stays one image.** Keep its layers together on a shared canvas at their original positions, even when unrelated content sits between them. A picture built from several separate bitmaps, drawings and labels is still one image, the same result `/combine-question-image` gives; only prose between parts or an inline position makes separate figures. Keep figures in their original order and inline position.
- **Picture choices:** one tight image per illustrated option, mapped to its printed letter, even in multi-row or multi-column layouts. Check every letter in order; artwork can sit beside or above its label, and a label with no text after it is still an option. Never show a combined choice sheet in place of separate options. Text-only and catch-all choices stay text.
- **Mixed choices:** a choice with text and a picture keeps its text and puts the picture inline as `![label](asset:file.png)`. An image-only choice is a bare asset reference.
- **Inline figures:** a figure printed inside a sentence goes inline at that position in every language, exactly once.
- **Verified against the source:** compare each body figure and each choice letter with the PDF page before solving or saving. Reuse an existing asset only when it is an exact, complete extraction.
- **Registered:** every new or repaired asset is registered in `source-extract/derived-assets.json` (a JSON array of `{ id, page, asset, width, height, displayWidth, displayHeight, sha256, sourceElementIds }`; append, never wrap) with its own display size at the 96/72 scale.
- **Never** placeholders, invented file names, drawing IDs in learner text, or asking the author to extract artwork. If artwork cannot be matched reliably, keep what exists and say which figure needs review.

## The page picture decides

A PDF's stored text can differ from what the page prints. Common cases: italic math letters stored as other characters (`ABCD` stored as `-./0`, `X` and `Y` as `<` and `=`, `m` as `8`, `S` as `9`, `a` and `b` as `B` and `D`, `²` as `;`), and formulas that are not stored at all ("Find ." for "Find m + n.").

- When a page picture is attached, compare every question, choice, unit and answer with it. Check single letters, digits, exponents, signs and gaps in particular. Where the stored text and the picture differ, transcribe what the picture shows, still verbatim: this corrects the PDF's stored text, never the paper's wording.
- Where they agree, copy the stored characters, so the transcription can be checked against them. The one exception is styled maths characters (`𝑨`, `𝟕`): write the normal ones, as the core rules say. The check treats both as the same.
- Write a formula that the stored text lacks or breaks up as LaTeX in `$...$`, including formulas in choices. Use a picture for a choice only when it shows a real figure, not a formula.
- Still map the question's text elements, also when their stored text is wrong.
- Never guess a symbol from the mathematics. If the picture is unreadable too, keep the stored text and name the place in the mismatch note.

## Correcting symbols

For the job that compares saved questions with their pages (Fix wrong symbols). The saved text was copied from the PDF's stored text, so it has the errors listed above.

- Compare every field of each question with the page: text, choices and units, then the translation and both explanations, which repeat the same wrong symbols.
- Correct only symbols: letters, digits, exponents, signs, units, formulas that are missing or broken, and words with unreadable characters. Never change, add or remove any other word, and never improve wording, spacing or layout.
- The translation and the explanations use the same corrected symbol as the printed text. When the translation describes the wrong symbol ("số thay cho dấu !"), say what the paper says instead ("giá trị của x").
- Keep the way the question already writes its math (plain or LaTeX). Use LaTeX for a restored formula that needs typesetting.
- A label inside a figure is evidence for the letter meant in the text, not something to correct.

## Transcribe first, then enrich with AI

The import has six goals, in this order: parse the PDF, extract each question's data (text, images, choices, printed answer), assemble it into the GetGo question structure (English and Vietnamese text, body image list, inline images, picture choices, explanation text and images), solve and explain it, translate it, then make a Dynamic version when that is safe.

- During transcription, copy the printed question and choices, including the Vietnamese stem if the PDF contains one. Leave Vietnamese empty when the source is English-only. Record an answer only if the source prints it, with the printed key text that states it (`answerSource`); an answer without that text is dropped. Preserve printed material in source provenance.
- Marks printed for a whole question, such as "(5 marks)" or "(5 điểm)", are metadata, not question text. Tools moves the printed label from the transcription into the question's `marks` number, in every language. When writing question files by hand, do the same. Numbers of points that belong to the problem itself, or marks printed for one part of a question, stay in the text.
- After transcription, send each question to the AI on its own, with its own images attached (body figures, inline figures, picture choices) and the learners' grade and age. One request solves the question, writes the English and Vietnamese explanations, and translates the question text. Do not batch several questions into one solve request.
- The solve request also returns the question's math as LaTeX (`latexEdits`), with pictures that show only text or formulas transcribed in the text, choices and shared context. Transcription itself stays verbatim, so the result can be checked against it. Real figures stay images, and the original picture files are kept.
- Save every valid part of the reply. A valid answer is an existing choice letter, or a value for an input question. When the AI's answer differs from the printed one, the question is solved again without the printed answer: if both solutions agree, their answer and explanation are saved; otherwise the printed answer is kept, without an explanation that contradicts it. Each case is flagged as a possible wrong answer, with the values in the feedback note. Never discard a translation, answer or explanation because a second AI pass disliked its wording; fix format deterministically instead (exact final answer line, stripped choice blocks, restored inline image references).
- Retry a question once when its answer is not a valid choice, an explanation is empty, or the translation lost an inline image. After that, save what is valid and record what is missing in the feedback note. A question the AI reports as unsolvable (missing or unreadable figure) keeps an empty answer and is flagged for review.
- Translate the question text, and return the Vietnamese text of the options listed in `optionsToTranslate` in their own field (`choicesVi`). Never append the choices, the answer or a solution to the Vietnamese text.
- A source-review flag triggers investigation and never excludes the question from solving or translation. Source element IDs such as `p2-image-5` in a warning are not a missing image. Words broken across PDF lines with a hyphen ("back-" + "wards") still match the transcription.
- Before retrying a question whose answer depends on artwork, repair the artwork mapping first. Compare the body figures and each choice letter against the PDF, verify the saved asset references in both locales, then rerun the solver with those verified figures.

## Dynamic step of an import

After Static is complete, generate a Dynamic version for every question (see `dynamic.md`). At the original parameters it must reproduce Static exactly: text, images, ordered choices, answer and both explanations, including Markdown and whitespace.

## Pictographs

Use `bitmap-group` assets for figures stored as adjoining bitmap strips. `bitmap-fragment` elements are provenance only; never map those fragments separately into a question or choice when their reconstructed group exists. Re-extraction must update grouped question references, not merely refresh individual fragment files.

Before reusing an embedded bitmap, inspect overlapping PDF drawing elements. A bitmap may be only the background of a composite figure; small animals, symbols, labels, and other essential marks can be vector overlays. Use the extractor's `composite-figure` asset when present, preserving `originalAsset`, `originalSha256`, and all `derivedFrom` IDs. Never replace a composite figure with its raw bitmap layer. Audit other bitmap figures in the same quiz when this defect is found.

On digital pages, map standalone printed option labels even when no words follow them. Artwork can be beside or above a label. Check every letter in source order rather than treating an empty transcription as a missing option. When adjacent aligned bitmap strips make up one body figure or picture choice, map the full set as a figure group. Use the first source ID as the image marker for that choice, retain every source ID for provenance, and render the complete bounds from the verified PDF. Do not emit strips individually or combine neighboring choices. Flag unverified slots in the import job for review.

A pictograph is one figure when its repeated symbols encode counts. Inspect every row in the source and preserve the number and arrangement of symbols. When the extractor lists individual icons, map their original drawing IDs as one figure group so the renderer can crop the entire chart. Keep nearby question text and answer labels outside the crop.

## Catch-all choices in structured reimport

Return the printed letter of a catch-all choice as `otherChoiceKey`, or an empty string when there is none (core rule).

## Validation

- Audit the saved question files for a nonblank prompt and learner-facing explanation in every language supported by the quiz. Run `npm run check:v3-bilingual-content -- --quiz <quiz-id> --verbose` from `tnp-getgo-tools` after a Content V3 import or resumed import. An enrichment checkpoint records that a pass ran. The saved fields determine completeness.
- Check the audit output before calling an import complete. If an AI pass skipped a question or produced an unverified result, retry the missing fields after recovering any required source evidence. Report unresolved question IDs and fields explicitly and retain those questions as drafts.
- If a page has little extracted text or a question contains only punctuation, check the original PDF page for text drawn as outlines or stored as a scan. Recover the printed prompt and options from that page with OCR and verify the transcription against the page before translating or solving. Keep outline or scan provenance with the recovered question.
- Separate source pixel resolution from display geometry. Preserve PDF placement bounds and use a common 96/72 display scale for all figures, including body, choices, and explanations. Do not use extraction DPI as display size.
- Register derived and repaired assets in `source-extract/derived-assets.json` with source element IDs, page, pixel dimensions, display dimensions, and SHA-256. Use deterministic `page-NNN-<target>-<hash>.png` names. Preserve original extracted files.
- A repair must be selectable in the extracted-assets picker after save and reload. Report unchanged outputs accurately and keep author-facing repair reports separate from learner explanations.

- Load the target topic through `loadContentV2WorkspaceFromFiles` and require zero issues.
- Confirm question count and unique IDs/orders. Check that each explicit `otherChoiceKey` points to the source choice at its original letter.
- Confirm every `asset:` reference exists.
- Confirm every question has non-empty `sourceContent.rawText` and resolvable element IDs.
- Check the reasoning, Markdown structure and final answer in English and Vietnamese independently. If a generated explanation fails these checks, request one focused correction. Flag unresolved explanations for review before treating them as ready.
- Reject learner-visible explanations that mention PDFs, source documents, imports, extraction, answer keys, marking schemes, worked solutions, missing source evidence, provenance, or AI reasoning. Check both English and Vietnamese variants.
- Hash-compare every reused embedded image with its `sourceContent` image element.
- Run targeted content tests and typecheck. Do not run a build unless the user explicitly requests it or repository instructions require the Tools restart exception.
- Never claim visual correctness from source code or tests; hand the result to the user for visual review after non-visual validation.

## Repairing an existing import

### Dynamic reimport

- Record `pdf-transcription-mismatch` with the affected question IDs and saved source diagnostics when Static verification blocks Dynamic. Inspect the mapped PDF elements and original paper for overlapping text fragments, incorrect reading order, or missing artwork before changing the transcription. Preserve source provenance and leave unresolved warnings open.
- Record `dynamic-fixed-placeholder` for a fixed generator that still needs a decision about safe variation. Use the verified Static prompt, choices, answer, figures, and bilingual explanations as the basis for any replacement. Preserve intentional fixed generators and document why variation would change the problem or make its answer unreliable.
- Compare the generated original against Static in every supported language. Verify distinct learner-visible outputs at sampled random parameters before reporting a generator as randomized. Report randomized, intentionally fixed, and blocked question counts. An import succeeds when it saves the best available draft. Keep question-level issues visible for follow-up, and continue importing, enriching, and generating eligible questions when another question needs review.

### Verify the paper before reusing anything

- For a wrong-paper or mixed-paper repair, rerun the full import from the selected PDF into fresh staging. Use the selected PDF and its verified extraction as the source for wording, option order, figures, and question count. Existing Static questions, Dynamic generators, question maps, and AI checkpoints can contain the same mismatch. Do not seed the new import with them or refresh only the artwork.
- Before applying the staged result, match every rendered prompt and option to its own printed question and choice letter. Verify each image against the source element and the source PDF hash. Check the entire paper, including the last printed question, and reject the staged import if any prompt or figure belongs to a different paper. For source pages with broken or missing text extraction, transcribe from the PDF page and keep the raw extraction in provenance.
- When checking other quizzes for the same defect as part of a repair request, rerun confirmed wrong-paper imports as well. Keep unconfirmed candidates separate from verified mismatches.

### Mandatory protection before bulk changes

- Before any batch extraction, repair, migration, or review-state update, inventory every target quiz and its tracked, untracked, ignored, and modified files. Never assume a prior commit included them. Verify the actual commit tree for every target question and required source/asset file.
- Create a durable pre-run backup outside the target directories before writing anything. Include exact question JSON, review flags, extraction manifests/maps, derived registries, and any assets that will be overwritten. Record the repository HEAD, file hashes, target list, and backup location in a persistent run report. Uncommitted review changes must be recoverable byte-for-byte; Git HEAD alone is insufficient.
- Reset static review only for individual questions affected by changed images. Text-only questions must retain their exact pre-run review state. Do not reset every question merely because another image in the same quiz changed. Preserve dynamic review independently.
- Record each changed image's old/new hash and geometry, the questions that reference it, and exact before/after review flags. Separate newly available but unmapped artwork from existing question assets; never infer that all questions require resetting.
- After a batch, verify text-only review flags and unaffected question content against the pre-run snapshot, not against a guessed Git baseline or another dataset. If recovery is necessary, restore only the fields changed by the batch and preserve later user edits. Never invent missing review states or mark them reviewed without evidence.
- Do not begin a batch if the pre-run snapshot or its read-back verification fails. Resolve the backup problem first.

### Conversational authoring

Image consistency is a required extraction outcome, not an optional later enhancement. Every emitted image reference must include verified PDF display dimensions at the common 96/72 scale, including inline images, bitmaps, vector figures, and replacements. Compare the complete sibling choice set, not just the named choice. A mixed-resolution set without display metadata is defective even if each file contains complete artwork. Repair and return the actual dimensioned references; never defer normalization to the user or declare that no change is needed solely because the artwork is complete.

Treat the latest message and prior turns as a conversation. Infer required text and image work from the request; do not require action checkboxes. Answer discussion questions directly without unnecessary question edits. When a requested correction needs inline figures, extract or render and register the actual source artwork before returning Markdown image references. Never delegate extraction back to the user, substitute descriptive placeholders, or report a requested image correction complete when only wording changed. Keep author-facing replies separate from student explanations. Preserve explicit user sizing for the same unchanged asset. For newly extracted or replacement artwork, use that crop’s own registered PDF display width and height at 96/72 scale. Rebuild its image reference from that record. Never carry width, height, scale, or original-size settings from the previous asset to a different crop. Follow the application's supplied write scope, modifying only permitted assets and provenance; question edits must remain reviewable proposals.

Re-run extraction into the existing `source-extract` directory, compare hashes and element IDs, update the question map, relink provenance, and replace only incorrect derived assets or transcriptions. Preserve reviewed answers and explanations unless the source or mathematics proves them wrong.

## Shared context questions

Some papers print a lead-in once for several questions: "Use the following information to answer questions 22 to 24", a results table, a story, a set of rules. Save it once as a context question, not inside each question (core rules).

- Detect it from printed wording that names a question range, or from data printed before a group of questions that all depend on it. A sentence that belongs to one question only is not a context.
- Return it in `contexts` with a short lowercase `key` (for example `fifa-2018`), its verbatim English and Vietnamese text (keep the lead-in sentence, tables as Markdown), its text element IDs, the printed numbers of every question that uses it, and in `printedBefore` the number of the first question printed after it. In a PDF that collects several exams, set its `exam` like its questions'. Do not repeat its text or element IDs in those questions.
- A question printed after a context belongs to that context unless its wording clearly points to another one. A question about the whole story or several contexts ("Put the events in order, according to the story") uses the context printed last before it.
- Tools saves it as `questions/ctx-<key>.json` with `kind: "context"`, no answer and an `order` where the source prints it, always before the first question that uses it, and sets `contextRef` on each question that uses it. It shows as Context A, B, … in Tools and as a lettered step on the web. Contexts are reviewed like any other question.

### Contexts when a quiz is imported again

- Find the contexts from the PDF as in a first import; never assume the saved quiz's contexts are right or complete.
- Tools matches each one to the saved context with the same questions and updates it under its ID, places it, keeps reviewed ones, and removes those no question uses. A context the new import does not find is kept with its questions and reported.

### Showing a context as printed

Learners see a shared context as the picture cut out of the PDF, with its original layout, whenever it can be cut out cleanly. The transcribed words are kept beside it for solving and translation. This task locates each context on its rendered pages.

- Return one region per page and column the context covers, in reading order. A context that continues on the next page gets a region on each page.
- A region covers everything the questions share: the title, the lead-in sentence, captions, speech bubbles, the table or picture with its labels, and any frame around them. A comic or a strip of pictures is one region, not one per picture.
- Read each edge from the labelled grid on the page, estimating between lines. Place it in the empty space around the context, never through a letter, a bubble or a frame.
- Leave out the questions and their choices, the question numbers, page headers and footers, contest logos, section titles such as "3 points", and page numbers.
- Return no regions when a question is printed inside the context's area and cannot be left out, when the context is not on the attached pages, or when it is only one or two sentences with no picture, table or special layout: that reads better as text.
- Match a context by its words and the questions that use it. Two contexts never share a region, except an instruction printed once for several groups, which only the first group's region includes.

### Fixing a quiz's contexts

This task corrects the contexts of a quiz that is already imported. Decide them again from the source, not from the contexts the quiz has now.

- Group questions by what the source shares between them: a passage, a table, a set of rules, or a picture printed above several questions that ask about it. Each shared item is its own context, used only by the questions that need it. A picture strip on every page gives one context per page; one passage for the whole paper gives one context.
- Put a shared picture in its context's images, not on the first question that uses it. Questions such as "Look at picture 1" or "Who tells Arthur where to find a sword?" need the picture above them even when it is stored on another question. A picture that only one question uses, or that decorates the page (a logo, a border), stays where it is.
- Keep each context where the source prints it: set `printedBefore` to the first question after it, even when that question uses another context. Link questions about the whole story as described above.
- Use the page order and the look of each picture to decide which questions continue it. A question after a page break may still belong to the previous picture.
- Copy the lead-in verbatim. An instruction printed once for several groups ("Read, look at the pictures and answer the questions.") is repeated in each group's context. Leave the text empty only when nothing is printed.
- Keep the stored Vietnamese text. When the quiz has Vietnamese questions and a context has none, translate it faithfully.
- Reuse the ID of a current context for the group that starts where it starts. Keep a context that is already right exactly as it is.
