# Normalize text, LaTeX, tables and choices

Module of the `getgo-ai` skill: read it with `SKILL.md` (the core rules), which define line breaks, Markdown, LaTeX, tables and choice layout. This module adds how each formatting task applies them.

GetGo Tools also has a rule-based Normalize (no AI, `src/features/quiz-editor/domain/normalize-question.ts`). AI output must already satisfy it, so Normalize changes nothing:

- Soft PDF line wraps joined; structural lines kept (list items, `A.` options, headings, tables, number grids, lines starting with an image or display math, equations).
- No repeated blank lines; one blank line only where Markdown needs it.
- Normal punctuation spacing; no repeated spaces outside math, tables, number grids and intentional answer blanks such as `(     )`.
- Choices printed under the Vietnamese stem moved out of it: Vietnamese words go to `answer.choices_vn`, repeated values are dropped.
- No raw `image:p1-image-4` source markers and no references to images that do not exist.
- A figure shared by every choice or duplicated in the stem is kept once.

## Format as a table (/use-table)

- Only reformat existing tabular material. Keep every word, number, punctuation mark and image reference in its original order, in each language independently.
- Use the core table format. Return no change for a language that needs none. Do not solve, translate, rewrite or add content.

## Format math as LaTeX (/latex)

- Convert all existing math, simple arithmetic included, to `$...$` or `$$...$$`. Leave already renderable notation and prose alone.
- Replace an image that shows only text or formulas with LaTeX in its place, in every language that shows it, also when it is a whole answer choice (same key). Transcribe the attached image completely, line by line (`aligned` or `\\` for several lines), with words in `\text{...}`. Keep an image that holds a figure, a diagram or anything unclear.
- Keep surrounding prose, line breaks, table structure, numbers and all other image references exactly. Return only changed fields, each complete.
- In a Dynamic generator, use `QB.latex` helpers and render at the text boundary; keep raw values in parameters and answers.

## Keep prompts and choices separate

Compare the Vietnamese stem with the English stem and the structured choices. Remove an appended A–E block, translated choices, an answer label or a solution from the stem; keep lettered statements the stem itself uses. For Content V3, `npm run check:v3-vietnamese-choices -- --verbose` in `tnp-getgo-quizzes` finds duplicated choice blocks in unreviewed Static questions; add `--write` after the npm argument separator only when the user asks to apply the repair (it verifies a byte-for-byte backup first).
