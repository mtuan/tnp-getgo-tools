import assert from "node:assert/strict";
import test from "node:test";
import { fixedNumericOptions } from "../src/features/ai/domain/fixed-numeric-options";
import { questionService } from "../src/features/quiz-editor/components/question-service";

test("fixed numeric options retain the source choices and generate new distractors", async () => {
  const question = questionService.createDynamicDraft({
    question_no: 11,
    text_en: "What number is in the box?",
    image_datas: ["asset:box.png"],
    answer: {
      type: "text_choice",
      choices: { A: "6", B: "13", C: "24", D: "29", E: "Some other number" },
      correct: "C",
      otherChoiceKey: "E",
    },
  });
  const input = { operation: "fix", instructions: "/dynamic-options", context: {}, route: "/quiz/q11", question } as const;
  const result = fixedNumericOptions(input);
  assert.ok(result);
  assert.equal(result.usage.totalTokens, 0);
  const draft = {
    ...question,
    advancedDynamic: {
      ...question.advancedDynamic!,
      ...Object.fromEntries(result.changes.map(change => [change.field, change.source])),
    },
  };
  const { question: original } = await questionService.generateDynamic(draft, true);
  assert.deepEqual(original.answer.choices, question.answer.choices);
  assert.equal(original.answer.correct, "C");
  const { question: generated } = await questionService.generateDynamic(draft);
  assert.equal(generated.text_en, original.text_en);
  assert.deepEqual(generated.image_datas, original.image_datas);
  const choices = generated.answer.choices!;
  assert.equal(choices[String(generated.answer.correct)], "24");
  assert.equal(choices[generated.answer.otherChoiceKey!], "Some other number");
  assert.equal(new Set(Object.values(choices)).size, 5);
  assert.ok(!Object.values(choices).some(value => ["6", "13", "29"].includes(String(value))));
  assert.equal(fixedNumericOptions({ ...input, instructions: "/dynamic-options use multiples of three" }), undefined);
});
