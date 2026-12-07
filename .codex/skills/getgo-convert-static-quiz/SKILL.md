---
name: getgo-convert-static-quiz
description: Convert static GetGo content-v2 quiz questions into dynamic QuizBuilder questions by inspecting nearby quiz records and the repository's current compiler, schema, persistence, and QuizBuilder implementations. Use for a whole quiz or selected static questions. Do not use for verified or image-dependent questions unless the user explicitly includes them.
---

# GetGo Static Quiz Converter

Use repository code and stored quiz records as the only source of truth. Do not rely on prose playbooks or generated authoring documentation.

## Inspect before editing

1. Read every requested question record in `tnp-getgo-quizzes/content-v2/topics/<topic>/quizzes/<quiz>/questions/`.
2. Read `quiz.json` and find the closest established dynamic questions in the same topic by mathematical structure, parameter shape, and answer interaction. Exclude every question being converted from the reference pool.
3. Read the applicable examples and live implementation paths in [references/code-map.md](references/code-map.md), following imported helpers when behavior is unclear.
4. Confirm how the Tools editor serializes and saves a dynamic question before changing stored records.
5. Exclude any record with `verified: true`. Do not convert an image-dependent question unless the user explicitly requests it and the dynamic output can preserve the image behavior.

## Convert each question

1. Preserve the original learning objective, difficulty, response type, and explanation intent. Treat `quiz.json.supportedLanguages` as the source of truth for localized question and explanation fields.
2. Replace fixed incidental values with bounded parameters that always generate a valid problem. Preserve intentional constants. Human characters' names that merely personalize a question are incidental: generate them with `QB.vi.name()`, `QB.vi.names(...)`, `QB.vi.person(...)`, or `QB.vi.people(...)`; keep a fixed human name only when that identity is mathematically or semantically essential.
   - Before replacing repeated references to one person, compare their exact forms in every source language. Do not collapse a full name, short name, nickname, or inconsistent spelling into one generated name when that changes any origin occurrence. When no documented helper represents the relationship, keep the source forms literal if the requested variation concerns other facts, or generate an explicit reviewed pair such as `{ fullName, shortName }` whose origin values reproduce every occurrence exactly. Never derive a nickname by arbitrary string slicing or treat separate source forms as locale variants.
   - For named animals, preserve the source animal names by default. Do not use human-name or person generators for animals. If varying their names is useful, choose distinct animal-appropriate nicknames from an explicit pool, preserving the source names in origin parameters. Keep each animal's identity consistent across the prompt, choices, answer, and explanations in every supported language.
   - Example: kangaroos named Hak, Tik, and Ank must not become Emma, David, and Amelia. Preserve Hak, Tik, and Ank while varying the race relationships or other suitable problem parameters.
3. Support every language declared by `quiz.json.supportedLanguages`, and only those languages, for both the question and its explanation:
   - For `"en"`, generate non-empty `text_en` and `explanation.en`.
   - For `"vi"`, generate non-empty `text_vn` and `explanation.vi`.
   - If both are supported, author equivalent English and Vietnamese content from the same parameters and mathematical objects. Do not make one locale a structural afterthought or wrap both languages into one field.
   - Omit unsupported localized generator fields rather than persisting empty placeholder strings. Existing empty unsupported-language fields are legacy data, not a pattern to copy.
   - When the static record lacks a required supported-language variant, translate it faithfully without changing the learning objective, mathematical constraints, answer, units, names, or difficulty.
   - Never emit an empty locale value. A supported locale must contain meaningful text; an unsupported locale key must be absent, not `""`.
4. Prefer existing `QB` helpers and the closest matching code pattern. Do not invent a new representation, parallel runtime, formatter, or evaluator when the topic already demonstrates the construct.
5. Keep generated and origin parameters limited to independent source facts. Calculate answers, choices, expressions, display strings, transliterations, and other derived values inside `questionGeneratorTs` or `explanationGeneratorTs`. For a Latin identifier derived from a Vietnamese name, use `QB.vi.toLatin(name)` and apply casing at the use site; do not generate or store a separate prefix parameter.
   - Preserve every generated source fact needed to derive or explain the answer. Do not discard operands, selected members, role assignments, or other primitive facts and later try to reconstruct them from an aggregate such as a product, sum, total, count, or answer. Reverse reconstruction is unsafe when several inputs can produce the aggregate or when it relies on a coincidental source constant.
   - Make the question, correct answer, and worked explanation consume the same authoritative generated facts. Derive each result from those facts; never introduce a hard-coded operand, divisor, factor, index, candidate identity, or intermediate value merely because it reproduces `originParamsTs`.
   - Example: if the generator selects `firstDigit` and `secondDigit`, return both digits for downstream use. The explanation must render `firstDigit * secondDigit` and `firstDigit + secondDigit`; it must not retain only `product` and invent `3` and `product / 3` from the static fixture.
6. Express bounds and constraints through the values they depend on so the relationship remains correct when the source changes. Do not repeat a coincidental literal bound. For example, after `const digits = QB.rnd.ints(3, 1, 9, { unique: true })`, choose an index with `const pos = QB.rnd.int(0, digits.length - 1)`, not `QB.rnd.int(0, 2)`. Apply the same rule to collection lengths, ranges, counts, and dependent limits throughout parameter generation.
7. Make `originParamsTs` reproduce the generated parameter keys, shapes, and runtime types exactly. Prefer a plain object; use a callback only when reconstructing runtime objects or declaring intermediate values is necessary.
8. Give distinct story roles distinct parameter names. Destructure generated names immediately and return the named roles. Keep an array when the values genuinely form one mathematical collection, and destructure it locally where its components are used.
9. Generate valid values constructively with existing constraints such as `unique`, `sorted`, `step`, `odd`, or `even`, or by deriving dependent values algebraically. Do not rely on unbounded retries.
10. Match the source interaction with the established answer helper: `input`, `multiple`, `nested`, `choice`, or `choiceCompare`. Put units in answer metadata and rely on input-type inference unless the source contract needs an explicit type.
    - For original parameters, use `QB.answer.fixedChoice` to reproduce the source choice values, order, and correct key. Preserve any source catch-all option, such as “None of the above,” explicitly with `{ otherChoice: originalText }` in both the original and random answer helpers. Count it separately from numeric distractors and preserve whether it is correct in the source. If its behavior cannot be preserved under random variation, use a fixed template.
    - Derive the tested expression, correct choice, and explanation from the same operands. During validation, check that random previews retain the source number of choices and any catch-all option.
    - A nested part that accepts several values must keep `correct` as an array. `QB.answer.nested` creates the nested `multiple_answer` contract; never flatten the values with `join(...)` into one text input.
11. Keep raw values in parameters and render them through the applicable helper in the question: `QB.fmt`, `QB.vi.list`, `QB.latex`, `QB.maths.calc`, `equation`, `sequence`, `measure`, or another demonstrated helper.
    - Render ordinal positions with the locale helpers in every supported language: `QB.en.ordinal(position)` and `QB.vi.ordinal(position)`. Do not interpolate the raw number where the source uses ordinal words, and do not manually reproduce ordinal grammar with `th`, `st`, `nd`, `rd`, `thứ`, or `QB.en/vi.number`. `QB.vi.ordinal(position)` already returns the complete phrase such as `thứ tám`, so compose `người ${QB.vi.ordinal(position)}`, never `người thứ ${QB.vi.ordinal(position)}`. Use the optional `true` flag only when the source intentionally requires the numeric short form: `QB.en.ordinal(position, true)` returns `8th`, while `QB.vi.ordinal(position, true)` returns `thứ 8`; otherwise keep the default word form.
      ```ts
      const ordinalEn = QB.en.ordinal(position)
      const ordinalVi = QB.vi.ordinal(position)
      return {
        text_en: QB.fmt`The pirate captain is in the middle and is also the ${ordinalEn} pirate from the front.`,
        text_vn: QB.fmt`Thuyền trưởng cướp biển ở chính giữa và cũng là người ${ordinalVi} tính từ đầu.`,
      }
      ```
    - Inflect English count nouns from the same numeric count wherever they appear in prompts, choices, or explanations. Use `QB.en.plural(count, 'row')` for the word alone, `QB.en.plural(count, 'row', { count: 'number' })` for `1 row` / `2 rows`, and `{ count: 'word' }` for `one row` / `two rows`. Pass `irregularPlural` in the options only when the helper's dictionary does not cover the noun. Do not hard-code `${count} rows`, `${count} row`, `${QB.en.number(count)} cars`, or manually append an `s` when counts can vary across singular and plural.
    - Keep surrounding agreement consistent too: use “There is” for one and “There are” otherwise, or choose a count-neutral sentence such as “In front of Robert: …”. Check every independently varying count. Original values must still reproduce the static wording; `2 rows` and `1 row` can both be preserved by one shared callback, so source matching is never a reason to retain incorrect grammar in random variants. Keep singular attributive compounds such as “a 5-year-old child” and invariant unit symbols such as `cm` unchanged.
    - Compute locale-independent rendered fragments once before returning the question and reuse the variable in every locale. Do not repeat the same helper call, options object, slot list, expression render, or other identical construction inside `text_en`, `text_vn`, or explanations. Keep locale-specific rendering separate only when wording, grammar, or helper options genuinely differ.
      ```ts
      const renderedSequence = seq.render({
        slots: [1, 2, 3, 4, 5, "(       )", 7, "…"],
        separator: " , ",
      })
      return {
        text_en: QB.fmt`Find the missing number. ${renderedSequence}`,
        text_vn: QB.fmt`Tìm số còn thiếu. ${renderedSequence}`,
      }
      ```
    - Derive answers and displayed values from the same domain object. Never duplicate a helper's internal formula beside it. For a missing sequence term rendered from `seq`, use `seq.at(index)` (one-based), not `start + (index - 1) * step`; for calculations, equations, and measurements, use their `value`, `solve()`, or conversion APIs rather than recomputing them separately.
    - Enumerate numbers by digit length and constraints with `QB.maths.numbers({ length, digits, duplicate, odd, even, where })`. Express digit predicates with helpers such as `QB.maths.digits`, `sumDigits`, `sum`, or `product`; do not replace this API with nested digit loops.
    - Represent consecutive arithmetic progressions with `QB.maths.sequence(...)`. Use the resulting sequence for calculation and its `render(...)`/`toText(...)` methods for authored sequence output; do not rebuild the progression with manual loops, array ranges, or hard-coded term lists.
12. Write a meaningful worked explanation for every supported language, even when the static explanation is empty. The explanation must show the reasoning or calculation that produces the answer, not merely repeat the answer.
    - Build explanations from the same parameters and domain objects used by the question. Use `QB.fmt` for prose and reuse `calc`, `equation`, `system`, `sequence`, or `measure` results instead of duplicating arithmetic.
    - When answer options represent separate shapes, groups, expressions, or other candidates with independently computable results, explain the result for **every option**, using its displayed label or an unambiguous description. Show the relevant source values, the operation, and the computed result, then compare those results to justify the selected answer. For example, for sums inside shapes, identify the numbers belonging to each shape and show its addition and total; do not merely state which shape has the largest sum. This should let a student follow the solution and an administrator audit the modeled membership and calculations.
    - Derive these per-option explanations from the exact same generated values and membership model used to calculate the answer. Keep option identities aligned after shuffling and recompute all displayed results for each variant. Do not hard-code source totals or independently reconstruct a second model in the explanation. If image membership is not established reliably, report that limitation instead of inventing values.
    - When a visual explanation needs labels, highlighted regions, construction lines, or another diagram, create an explanation diagram based on the actual question image. Preserve all original geometry, intersections, proportions, and mathematically relevant details; add only the annotations needed to support the reasoning. Use the same labels consistently in the diagram and every supported explanation language. For dynamic variants, keep annotations aligned with the generated parameters; never attach a fixed diagram that contradicts a variant.
    - Save the completed explanation diagram in the same quiz's `assets/` folder under a descriptive, non-conflicting filename. A generated image left only in a Codex image-output directory is not a saved quiz asset: copy the selected file into the quiz and verify the destination exists. Link it through the stored question's `explanation.images` using `asset:<filename>`, preserving any existing explanation images. When returning runtime question data, follow the current explanation-image serialization and rendering contract rather than inventing another field.
    - In a Tools AI proposal, return the actual structured content patches needed to attach the diagram and update the answer/explanation. Static-only instructions require `staticQuestionChanges` for the affected paths, including `/explanation/images`; they do not authorize changing dynamic generators. Never claim that an answer, explanation, or diagram attachment was updated when the returned change arrays are empty. If asset creation or copying is unavailable in the current environment, state that limitation and report the generated source path and intended quiz destination; do not fabricate an asset reference or claim persistence.
    - Format explanations for reading, not as a dense paragraph. Use a short introductory sentence, one calculation or answer option per line, and a short concluding comparison or answer. Use Markdown bullets for parallel options and numbered steps for dependent reasoning. Indent continuation lines beneath their item, separate distinct sections with a blank line, and keep English and Vietnamese layouts equivalent. Use literal multiline `QB.fmt` templates with normal source indentation; do not insert newline escape strings. Show compact full calculations such as `A: 7 + 4 + 2 + 8 + 3 = 24`, not just totals. Keep prose concise and avoid repeating the prompt or explaining trivial arithmetic in separate paragraphs.
    - Keep time calculations in the representation already established by the problem. When a clock time has been found and the next step only adds or subtracts a duration, show that direct clock-time operation (for example, `4:10 p.m. − 10 minutes = 4:00 p.m.`). Do not convert to minutes after midnight merely to perform that step. Use minutes after midnight only when the conversion itself is necessary to resolve a boundary, compare non-aligned times, or calculate an elapsed interval that is not clearer as clock arithmetic. Format times naturally in each locale and do not add sentence punctuation when the formatted time already supplies it.
    - Prefer a teachable pattern, decomposition, place-value argument, counting formula, or grouping strategy over exhaustive listing. Enumerate every candidate only when there are at most 10 candidates and the list itself is pedagogically useful. When there are more than 10 candidates, the solution must not list all numbers, digits, cases, or occurrences as its primary reasoning or as an intermediate verification step; count them by structure instead (for example, split by place value, count complete groups, handle boundary cases, and combine the subtotals).
    - Keep English and Vietnamese explanations mathematically equivalent. Locale-specific prose may differ naturally, but intermediate values, operations, units, and conclusions must agree.
    - Do not introduce new random values or call random/name generators inside `explanationGeneratorTs`; explanations must describe the already-generated question.
13. Preserve `question_no`, source wording where compatible with the quiz's supported languages, response contract, choice semantics, units, and intentional constants.
14. Explicitly return the static question's image asset references in `questionGeneratorTs` as `image_datas`, preserving their order and any `?label=` suffix. Preserve image answer choices as choices. This applies to decorative images as well as figures needed to solve the question. If a source figure contains fixed data, keep the displayed and calculated values consistent with that figure in every generated variant. Use fixed parameters for the values that cannot safely vary.
15. Omit empty optional question data instead of writing placeholders. In particular, do not emit `image_datas: []`, `text_en: ""`, `text_vn: ""`, `explanation.en: ""`, or `explanation.vi: ""`. Apply the same rule to other optional empty strings, arrays, or objects in generated and persisted question content. Preserve required schema fields and meaningful `0`, `false`, and non-empty values. This rule does not remove required fields from the AI proposal response schema.
16. Produce the persisted fields emitted by the current Tools save path, including source, compiled output, origin data, explanation source, and the current QuizBuilder API version.
17. Never set `verified: true`, publish content, or deploy.

### Choose helpers by responsibility

Use the narrowest existing helper that owns the mathematical or language concept. Read its live implementation and nearby records before using it; do not manually reproduce behavior already exposed by the helper.

- `QB.fmt`: compose each supported locale's question and worked explanation around already-rendered values. For multiline content, put the opening backtick, each content line, and the closing backtick on separate source lines. Indent content one normal code level beyond its property and align the closing backtick with the property; `QB.fmt` removes that source indentation from the rendered output. Never insert `\\n`, `${'\\n'}`, or another newline escape/interpolation. It does not own arithmetic, equation parsing, sequence indexing, unit conversion, or answer calculation.

  ```ts
  return {
    vi: QB.fmt`
      First line
      Second line
    `,
  }
  ```
- `QB.vi` / `QB.en`: generate and render locale-specific names, number words, ordinals, lists, colors, classifiers, and other language rules. Do not manually concatenate locale grammar when a locale helper exists.
- `QB.latex`: represent notation that requires structured mathematical typesetting. Keep raw source facts in parameters and build the rendered expression at the question boundary.
- `QB.maths.calc`: represent every authored arithmetic expression that the learner evaluates, including every intermediate operation introduced while explaining an equation. Create a separate calculation object for each displayed addition, subtraction, multiplication, or division; do not stop after wrapping only the first step. Interpolate the calculation object directly into `QB.fmt` to render the expression with its computed result; this is the default and must not be written as `${calculation.render()}`. Use `renderExpression()` only when the computed result must be omitted, and read the numeric answer from `.value`. Do not manually interpolate operands, operator glyphs, and results into prose when a calculation object can own and render that expression. For example, explain `x - a = b` with `const addition = QB.maths.calc\`${b} + ${a}\`` and `x = ${addition}`, not `x = ${b} + ${a} = ${equation.solve()}`.
- `QB.maths.equation`: represent equality with one or more unknowns. Interpolate the same equation object into the prompt and use `.solve()` for linear equations and supported reciprocal-linear forms such as `54 / y = 6` or `54 / (y + 1) = 6`. Reciprocal solving requires a constant numerator, one linear denominator, and a constant opposite side; general rational equations, variable-by-variable products, and nonlinear powers remain unsupported. Do not create a second equivalent equation or duplicate the algebra outside the object when `.solve()` supports the authored form.
- `QB.maths.system`: represent and solve a system of linear equations. Render and solve the same system object; supply known variable values through its supported API.
- `QB.maths.sequence`: represent arithmetic, bounded, indexed, or recurrence sequences. Use `render(...)` / `toText(...)` for display, one-based `.at(index)` for a requested term, `.toArray()` for aggregate calculations, and `.next()` only relative to a configured sequence count. Never restate the sequence formula outside the object.
- `QB.maths.measure`: represent quantities with units. Use its render, arithmetic, and conversion methods, and put the requested answer unit in answer metadata. Do not manually multiply by unit conversion factors.
- `QB.maths.numbers`, `number`, `digits`, `fromDigits`, `sumDigits`, `sum`, and `product`: use these for bounded enumeration and digit operations. Prefer their native constraints and predicates over loops or handwritten place-value logic.
- `QB.maths.comparisonSign(left, right)`: return the comparison sign `>`, `<`, or `=` for two numeric values. Use it when question or explanation text needs the sign; do not duplicate the ternary comparison. Use `QB.answer.choiceCompare(left, right)` when the sign is the learner's choice answer, since that helper delegates to the same comparison logic.
- `QB.linq`: filter, order, group, count, and aggregate an already-defined collection. It should operate on values produced by the relevant domain helper, not replace that helper.
- `QB.answer`: use `input`, `multiple`, `nested`, `choice`, `fixedChoice`, or `choiceCompare` to preserve the interaction contract. Derive the correct value first from the owning domain object, then pass it to the answer helper. Prefer helper defaults: call `choiceCompare(left, right)` for the standard `>`, `<`, `=` labels, and pass its third argument only when customizing those labels (for example, `X > Y`, `X < Y`, `X = Y`).

## Avoid false conventions

- Do not use a newly converted record as precedent for another record in the same conversion.
- Do not pass `answer`, `correct`, rendered expressions, or derived choices through parameters when they can be calculated from source facts.
- Do not copy legacy inconsistencies such as loose equality, redundant or unsupported language fields, unnecessary `let`, empty explanations, misspellings, or manual formatting when a current helper exists.
- Do not generalize from a single example when a closer structural match exists elsewhere in the topic.

## Validate after generating the quiz

Run a separate validation pass after generating the requested dynamic code. Use the same QuizBuilder runtime, quiz shared code, and preview comparison as GetGo Tools. For every converted record:

1. Parse it with the current content-v2 schema.
2. Compile its source through the same builder used by GetGo Tools.
3. Generate from its origin parameters and require an exact or partial preview match. Accept formatting-only differences or a match in one available source language when the rendered answer, choices, and image references match. Confirm every language in `quiz.json.supportedLanguages` has non-empty question and explanation content, and no unsupported locale is emitted by the generators.
4. Reject generated or persisted question content containing empty optional placeholders, including empty `image_datas`, unsupported empty locale keys, and empty optional explanation values.
5. Validate the generated parameter space, not only the origin fixture. Verify the generator itself returns the required image references for the question and answer choices in every case checked. Assert that each case renders, has a valid answer, obeys all arithmetic and range constraints, and has non-empty, mathematically consistent question and worked-explanation content in every supported language.
   - When parameters select from an explicit finite pool, exercise every selectable item or tuple. For finite combinations that are too large to enumerate, cover every boundary and every meaningful equivalence class, then add at least 30 deterministic seeded samples. For open or very large ranges, cover boundaries and exceptional branches plus at least 30 deterministic seeded samples. Random previews alone are not sufficient because they may repeatedly miss one candidate.
   - For every exercised case, independently recompute the expected result from the generated source facts and compare it with the stored correct answer. Inspect the rendered explanation and require every stated operand, intermediate calculation, unit, and conclusion to agree with those same facts and the correct answer. Compilation, successful rendering, absence of exceptions, and a valid answer shape do not establish mathematical correctness.
   - Reject `NaN`, infinities, invalid domain values, and unexplained long decimal expansions in learner-facing text. Treat those as useful defect signals, not as the only semantic check: an explanation can be wrong while containing only clean integers.
   - For every count that can reach one, explicitly exercise a valid singular variant and a valid plural variant, including independently varying counts in the same sentence. Inspect noun and verb agreement in the prompt, choices, and explanation; random sampling alone may miss a boundary value. Do not widen parameter ranges or change mathematical logic merely to test grammar.
6. If validation fails, give AI the current source and the diagnostics for one focused repair, then rerun the original and randomized checks. Keep the repaired source only if it passes. Persist unresolved diagnostics as `dynamicValidation: { status: "error", diagnostics: [...] }`, preserving the static question and any original dynamic source for review. Mark successful checks with `dynamicValidation: { status: "passed" }`.
7. Run the relevant repository typecheck or targeted test when implementation code changed. Do not run a build unless the user explicitly requested that build.
8. If the runtime boundary changed, follow the repository restart rules and confirm startup. Data-only question changes do not require an application restart unless the active runtime caches those records.

## Preserve review boundaries

- Treat generated content as a proposal for administrator review.
- Do not silently correct an apparent source-content mistake. If correction is necessary for a mathematically valid dynamic template, make the smallest correction and report it explicitly.
- Do not alter neighboring quizzes merely to standardize style.
