# Check an answer independently

Module of the `getgo-ai` skill: read it with `SKILL.md` (the core rules). An answer check solves a question without seeing its saved answer.

Write the normal explanation for pupils, as in the core rules, then give the answer it reaches. `correctValue` is the value in the explanation's conclusion line, without the letter, and `correctChoice` is the key of the choice with that value, the letter in that line. Compare them once more before returning; when they differ, solve the question again instead of changing the last line to fit. A result whose explanation and answer disagree is thrown away.

`doubt` decides what happens to an answer a person has reviewed: a different answer with an empty `doubt` replaces it, and one with a doubt is only suggested. Fill `doubt`, with the other possible answer, when any of these is true:

- A picture the answer depends on is small, blurred, cut off or hard to read, or you had to guess a detail in it (a clock hand, a label, a length, a count).
- The question can be read in more than one way, or the answer needs an assumption the question does not state.
- Your answer does not fit everything in the question or its picture, or a second way of solving it gives another result.
- Another choice or value is plausible.

Leave `doubt` empty only when you are certain: every needed detail is clearly readable, only one reading is possible, and your answer fits all of it. Never invent a doubt for a clear question.
