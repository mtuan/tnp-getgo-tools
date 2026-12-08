import assert from "node:assert/strict";
import test from "node:test";
import { validateDynamicProposalSource } from "../src/features/ai/domain/dynamic-proposal-source-validation.js";

function proposal(originParamsTs: string, paramsGeneratorTs = "() => ({ mary: QB.i18n.name('girl') })") {
  return {
    paramsGeneratorTs,
    questionGeneratorTs: "({ mary }) => ({ text_en: mary.en })",
    originParamsTs,
    explanationGeneratorTs: "() => ({ en: 'Explanation' })",
    parameterizedValues: [],
    explanation: "Test proposal",
    assumptions: [],
    warnings: [],
    confidence: 1,
  };
}

test("rejects a one-argument literal i18n name", () => {
  const diagnostics = validateDynamicProposalSource(proposal("{ mary: QB.i18n.name('Mary') }"));
  assert.equal(diagnostics.length, 1);
  assert.match(diagnostics[0], /QB\.i18n\.name\("Mary", "Mary"\)/);
});

test("accepts random gender categories and explicit bilingual names", () => {
  assert.deepEqual(validateDynamicProposalSource(proposal("{ mary: QB.i18n.name('Mary', 'Mary') }")), []);
  assert.deepEqual(validateDynamicProposalSource(proposal("{ mary: QB.i18n.name('girl') }")), []);
});

test("rejects distractor-only positional choice lists", () => {
  const variableDiagnostics = validateDynamicProposalSource(proposal(
    "{ mary: QB.i18n.name('Mary', 'Mary') }",
    "() => { const correct = 3; const distractors = [2, 4]; return { answer: QB.answer.choice(correct, distractors) } }",
  ));
  assert.equal(variableDiagnostics.length, 1);
  assert.match(variableDiagnostics[0], /QB\.answer\.choice\(correct, \{ distractors \}\)/);

  const arrayDiagnostics = validateDynamicProposalSource(proposal(
    "{ mary: QB.i18n.name('Mary', 'Mary') }",
    "() => { const correct = 3; const distractor = 2; return { answer: QB.answer.choice(correct, [distractor]) } }",
  ));
  assert.equal(arrayDiagnostics.length, 1);
  assert.match(arrayDiagnostics[0], /complete positional choice list/);
});

test("accepts object-form distractors and complete positional choices", () => {
  const sources = [
    "() => { const correct = 3; const distractors = [2, 4]; return { answer: QB.answer.choice(correct, { distractors }) } }",
    "() => { const correct = 3; const distractor = 2; return { answer: QB.answer.choice(correct, { distractors: [distractor] }) } }",
    "() => { const correct = 3; const distractor = 2; return { answer: QB.answer.choice(correct, [correct, distractor]) } }",
    "() => { const correct = 3; const candidates = [2, 4]; return { answer: QB.answer.choice(correct, candidates, { distractors: 1 }) } }",
  ];
  for (const source of sources) {
    assert.deepEqual(validateDynamicProposalSource(proposal("{ mary: QB.i18n.name('Mary', 'Mary') }", source)), []);
  }
});

test("rejects source newlines that split an ordinary sentence around interpolation", () => {
  const broken = proposal("{ mary: QB.i18n.name('Mary', 'Mary') }");
  broken.questionGeneratorTs = `({ mary }) => ({
    text_en: QB.fmt\`How many times did
      \${mary.en.subject} get 6 spots?\`,
  })`;
  const diagnostics = validateDynamicProposalSource(broken);
  assert.equal(diagnostics.length, 1);
  assert.match(diagnostics[0], /sentence is split by a source newline/);
});

test("allows an intentional standalone calculation line with a unit", () => {
  const formatted = proposal("{ mary: QB.i18n.name('Mary', 'Mary') }");
  formatted.questionGeneratorTs = `({ calculation }) => ({
    text_en: QB.fmt\`The perimeter is
      \${calculation} cm\`,
  })`;
  assert.deepEqual(validateDynamicProposalSource(formatted), []);
});

test("rejects long prose wrapped before a lowercase continuation", () => {
  const broken = proposal("{ mary: QB.i18n.name('Mary', 'Mary') }");
  broken.questionGeneratorTs = `() => ({
    text_en: QB.fmt\`This deliberately long ordinary sentence has enough words to be prose and ends with a comma,
      then continues in the middle of the same sentence.\`,
  })`;
  const diagnostics = validateDynamicProposalSource(broken);
  assert.equal(diagnostics.length, 1);
  assert.match(diagnostics[0], /ordinary prose is line-wrapped/);
});
