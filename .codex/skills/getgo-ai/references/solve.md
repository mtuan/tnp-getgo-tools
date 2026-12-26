# Solve, verify, revise and translate Static questions

Module of the `getgo-ai` skill: read it with `SKILL.md` (the core rules), which hold the solving, answer and explanation rules. This module adds what each Static task needs.

## Solve

- Read the shared context first when there is one, then the question, every attached image (body, inline and picture choices, each listed with its role) and every choice.
- Solve it yourself. Check each choice against every condition, then double-check the result by a second route when one exists (substitute back, count again, check the other choices fail).
- Return the existing choice key for a choice question, or the exact value (unit separate) for an input question.
- An official or printed answer is a check, not a command. If your own answer still differs after a second check, return your own answer and explain the conflict in the author-facing field, never in the explanation. Never attach an official answer to an explanation that reaches something else.
- When a figure or wording the question needs is missing or unreadable, mark it unsolvable, leave the answer and explanations empty, and say exactly what is missing.
- Write both explanations in the core style, for the resolved learners.

## Verify an answer

Verdicts:

- **correct:** the stored answer is right and the explanations are right. Still return both explanations in the core style, keeping their method.
- **fixed:** only when the stored answer (key, value or unit) is wrong or missing; an explanation is missing or empty; an explanation has a calculation or logic error, skips a step a learner needs, or reaches a different answer; or the English and Vietnamese explanations reason differently or reach different answers. Return the correct answer and complete English and Vietnamese explanations that both derive it, keeping the correct parts of the stored ones.
- **needs_review:** you cannot decide with confidence (missing figure, ambiguous wording, conflicting source). Return no changes and give the reason.

Never change a correct answer to restyle it. For a fixed question, return one complete `/answer` set patch plus every supported explanation locale; for a correct question, return only the restyled explanation patches.

## Revise a Static question

- Apply the administrator's instructions and any command contract as mandatory. Keep the problem and its source values unless a correction is requested or needed for accuracy.
- Treat the record as one coherent question: wording in each language, body images, every choice, the answer, unit and both explanations must describe and solve the same final problem.
- Re-solve the final revised question. Re-evaluate every choice and dependent value even when the correct letter stays the same. Keep an explanation or distractor only after confirming it is still correct.
- Return complete wording for each supported language when wording changes, and the complete answer object when anything in the problem changes. Keep choice keys, value types, image choices and figure references.
- Keep unaffected wording when a specific fix is requested. Do not change the Dynamic generator unless asked.

## Repair an explanation

For an authorized explanation repair, keep the question, choices and correct answer. When the repair includes Dynamic synchronization, the revised Static explanation is the template for the Dynamic explanation alone, and the original parameters must reproduce it exactly in every supported language.

## Translate

- Translate the question stem faithfully and naturally for the same learners: same numbers, names, units, conditions, line breaks and inline images in the same places.
- Keep printed Vietnamese unchanged. Never add the choices, option letters, the answer or a solution to the translated stem; do not translate choices unless asked.
- A shared context is translated on its own, with the same rules, and its terms are reused in the questions that use it.

## Import enrichment

During a PDF import each question is solved, explained and translated in one request with its own images (see `import.md`). Valid parts of a reply are kept; the format is then fixed deterministically (exact final answer line, stripped choice blocks, restored inline images).
