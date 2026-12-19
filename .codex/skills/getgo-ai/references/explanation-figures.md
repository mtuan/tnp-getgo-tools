# Explanation figures

Use this reference whenever you write or rewrite a question explanation (static `explanation.en`/`explanation.vi` or `explanationGeneratorTs`). A clear, labelled figure often teaches geometry, counting and spatial reasoning better than prose. Draw one when it helps; skip it when text is already clear.

## When to draw

Draw an explanation figure when at least one of these is true:

- The explanation needs to **name things that are not named in the question**: points (A, B, C…), sides, angles, regions, pieces, rows/columns, cells, paths or shapes. If you would write "the top-left triangle" or "the second small square from the right", label it in a figure and refer to the label instead.
- The reasoning **adds something to the picture**: a construction line, a cut, a fold, a split into pieces, a highlighted region, a shading pattern, a rotated or reflected copy, arrows for movement.
- The solution **counts or groups items** in a figure (triangles in a shape, squares on a grid, cubes in a stack) and each counted group should be visible.
- The reasoning follows **steps that change a picture** (folding, rotating, moving pieces, filling a grid, a path through a maze). Use one figure with numbered stages, or a small step strip.
- A **number line, table, grid, tree diagram, bar model or Venn diagram** would make a calculation or case split much easier to follow than sentences.

Do **not** draw when:

- The solution is pure arithmetic or a short chain of calculations that reads clearly as text.
- The original figure already shows every label and the explanation only needs to refer to what is visible.
- You cannot establish the figure's facts reliably from the question and its images. Then say what is uncertain instead of drawing a guess.
- For a dynamic question, the figure would be wrong for some generated variants (see "Dynamic questions").

At most two figures per explanation. One is usually enough.

## Keep the original figure

- Base an annotated figure on the actual question figure: same shapes, proportions, positions, orientation, counts and colours that matter. Do not simplify away anything the reasoning depends on.
- Never edit, overwrite or replace the question's own image assets (`image_datas`, choice images). Create a new file for the explanation figure.
- Add only what the reasoning needs (labels, highlights, extra lines, arrows). Draw additions in a distinct accent colour or dashed style so the learner can see what is original and what was added.
- If the original is a bitmap that you cannot redraw faithfully, redraw only the schematic part the reasoning needs, and keep it clearly consistent with the original (same layout and counts). Do not claim it is the original.

## Labels must match the text

- Every label used in the explanation text must appear in the figure, and every label in the figure must be used or obviously meaningful in the text.
- Use the same label spelling, case and style in the figure and in both languages: e.g. points `A`, `B`, `C`; regions `1`, `2`, `3`; pieces `P`, `Q`. Labels are language-neutral; do not translate them.
- Do not reuse a label that already means something else in the question (for example, answer letters A–E for choices). If the question already labels points, keep those labels and continue the sequence for new ones.
- Use numbers that match the text exactly (lengths, angle sizes, counts).

## Both languages

- Put figure text in labels and numbers only, so one figure serves every supported language. Avoid words inside the image.
- If words inside the figure are unavoidable, create one file per supported language (`…-en.svg`, `…-vi.svg`) and reference each from its own language's explanation.
- Insert the figure at the same step in the English and Vietnamese explanations, with an equivalent alt text (`![Figure](...)` / `![Hình](...)`).

## How to build the figure

- Prefer **SVG** written by hand: clean lines, exact coordinates, crisp at any size, small file size. Use PNG only when you must annotate a raster original you cannot redraw.
- SVG requirements:
  - Include `xmlns="http://www.w3.org/2000/svg"` and a `viewBox`; also set `width` and `height` to the intended display size.
  - Self-contained: no external fonts, images, scripts, CSS files or links. Use `font-family="Arial, Helvetica, sans-serif"`.
  - White or transparent background, dark strokes (`#222`), stroke width about 2 at display scale, label font size 14–18 px, one accent colour (e.g. `#e4572e` or `#1f77b4`) for additions, light fills (opacity ≤ 0.35) for highlighted regions.
  - Place labels just outside points and lines so they never overlap strokes or each other.
  - Keep it readable for children: large labels, generous spacing, no clutter.
- Size: typically 240–480 px wide and at most about 360 px tall. Small diagrams (a single triangle, a number line) about 240–320 px wide. Match the scale of the original figure when annotating it.
- After writing the file, re-read it to confirm it is valid XML and that every label in the text is in the file.

## Storing and placing the figure

- Save the file in the same quiz's `assets/` folder with a descriptive, unique name: `<questionId>-explanation-<short-description>.svg` (for example `q12-explanation-labelled-triangles.svg`). Never overwrite an existing asset.
- Reference it with `asset:` exactly like question images. Place it **inline** in the explanation text where it helps, on its own line, separated by blank lines:

  ```
  Label the corners A, B, C and D.

  ![Figure](asset:q12-explanation-labelled-triangles.svg)

  Triangle ABD and triangle BCD have the same area, so …
  ```

  Vietnamese uses the same asset: `![Hình](asset:q12-explanation-labelled-triangles.svg)`.
- An inline image needs no `explanation.images` entry. Keep any existing `explanation.images` entries unchanged.
- Do not add `?width=`/`?height=` unless the figure must display at a different size than its own `width`/`height`; if you do, use `?size=custom&width=…&height=…` like other inline images.
- Only reference files that actually exist. If you cannot create files in the current job, do not invent an `asset:` reference: write the explanation in text and say in the response that a figure would help and what it should show.

## Dynamic questions

- A fixed figure is allowed only when every generated variant shares the same picture and labels (for example the figure is fixed and only unrelated numbers vary, or the labels carry no numbers).
- If numbers shown in the figure vary, either keep those numbers out of the figure (use labels and put the numbers in the text), or do not add a figure.
- Never attach a figure that contradicts any variant. When unsure, explain in text only.

## Checklist before returning

1. The figure is needed: it names, adds or groups something the text would otherwise describe awkwardly.
2. The original figure's facts are preserved; question images are untouched.
3. All labels match between figure, English text and Vietnamese text.
4. The file exists in the quiz `assets/` folder and is referenced inline with `asset:` in every supported language.
5. The returned change set includes the explanation text changes that contain the reference.
