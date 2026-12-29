import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { blindAnswer, checkAgrees, needsAnswerCheck, type AnswerCheck } from "../src/features/ai/domain/answer-checks.js";
import { answerCheckContext, parseAnswerCheckRequest, runAnswerChecks } from "../src/features/ai/main/answer-check-jobs.js";
import { applyAnswerVersion, loadQuizAnswerChecks } from "../src/features/ai/main/answer-check-store.js";
import { RejectedProposalError } from "../src/features/ai/domain/rejected-proposal.js";
import type { AiMigrationRuntime } from "../src/features/ai/main/ai-migration-runner.js";
import type { AiMigrationJob } from "../src/shared/domain/models.js";

const check = (value: string, extra: Partial<AnswerCheck> = {}): AnswerCheck => ({ id: value, jobId: "job", checkedAt: "2026-01-01T00:00:00.000Z",
  model: "claude-code-cli", contentHash: "h", outcome: "replaced", previous: { correct: "", explanation: { en: "", vi: "" } }, correctChoice: "", correctValue: value, explanation: { en: "", vi: "" }, ...extra });

test("the answer sent to be solved holds nothing that gives the answer away", () => {
  assert.deepEqual(blindAnswer({ type: "multiple_answer", correct: ["2", "3"], separator: ",", orderRequired: true, verify: { source: "x" }, hint: "2" }),
    { type: "multiple_answer", separator: ",", orderRequired: true, answerCount: 2 });
});

test("items to pick in order are sent without their order or how many are right", () => {
  const answer = { type: "multiple_answer", correct: ["c", "Option 2"], orderRequired: true, inputType: "text",
    options: [{ value: "c", text_en: "c" }, { value: "Option 2", text_en: "$a^2$" }, { value: "b", text_en: "b" }] };
  const blind = blindAnswer(answer);
  assert.deepEqual(blind.items, { "#1": "$a^2$", "#2": "b", "#3": "c" });
  assert.deepEqual(Object.keys(blind), ["type", "items", "answerFormat"]);
  assert.ok(checkAgrees(answer, check("#3, #1")));
  assert.ok(checkAgrees(answer, check("c, a^2")));
  assert.ok(!checkAgrees(answer, check("#1, #3")));
  assert.ok(!checkAgrees(answer, check("#3, #1, #2")));
  assert.ok(!checkAgrees(answer, check("#3, x")));
});

test("a check agrees with two pairs in any order, and never sees them", () => {
  const answer = { type: "multiple_input", correct: ['{"x":"6","y":"5"}', '{"x":"3","y":"10"}'], anyOrder: true, inputs: [{ correct: { x: "6", y: "5" } }, { correct: { x: "3", y: "10" } }] };
  const check = (correctValue: string) => ({ correctChoice: "", correctValue });
  assert.ok(checkAgrees(answer, check("x = 3, y = 10; x = 6, y = 5")));
  assert.ok(checkAgrees(answer, check("(6, 5) and (3, 10)")));
  assert.ok(!checkAgrees(answer, check("x = 6, y = 10; x = 3, y = 5")));
  assert.ok(!checkAgrees({ ...answer, anyOrder: undefined }, check("(3, 10), (6, 5)")));
  assert.equal(JSON.stringify(blindAnswer(answer)).match(/6|10/), null);
});

test("answers agree by value, not by format", () => {
  const agrees = (correct: unknown, value: string, answer = {}) => checkAgrees({ correct, ...answer }, check(value));
  assert.ok(agrees("0.5", "$\\frac{1}{2}$"));
  assert.ok(agrees(21, "21 cm"));
  assert.ok(agrees("1000", "1,000"));
  assert.ok(agrees("1.5", "1 1/2"));
  assert.ok(!agrees("11/2", "1 1/2"));
  assert.ok(!agrees("1375775540", "15"));
  assert.ok(!agrees("", ""));
  assert.ok(agrees(["2", "3"], "3, 2"));
  assert.ok(!agrees(["2", "3"], "3, 2", { orderRequired: true }));
  assert.ok(checkAgrees({ correct: "B", choices: { A: 1, B: 2 } }, check("2", { correctChoice: "B" })));
  assert.ok(!checkAgrees({ correct: "B", choices: { A: 1, B: 2 } }, check("2", { correctChoice: "A" })));
});

test("only a check that confirmed the saved answer ends the checking", () => {
  const needs = (correct: string, ...checks: AnswerCheck[]) => needsAnswerCheck({ correct }, "h", checks);
  assert.ok(needs("5"));
  assert.ok(!needs("5", check("5", { outcome: "agrees" })));
  assert.ok(!needs("5", check("5", { outcome: "applied" })));
  assert.ok(needs("5", check("5", { outcome: "updated" })));
  assert.ok(needs("5", check("5", { outcome: "unconfirmed" })));
  assert.ok(needs("7", check("5", { outcome: "agrees" })), "the answer changed since");
  assert.ok(needs("5", check("5", { outcome: "agrees", contentHash: "old" })), "the question changed since");
  assert.ok(needs("7", check("5"), check("5")), "differences are checked again every run");
  assert.ok(needs("5", check("5")), "a version taken from a check is checked again");
});

test("answers of several values agree when only their format differs", () => {
  const agrees = (correct: string, value: string) => checkAgrees({ correct }, check(value)) && checkAgrees({ correct: value }, check(correct));
  for (const [left, right] of [
    ["(3, 10) and (6, 5)", "x = 3, y = 10; x = 6, y = 5"], ["$(3,10)$ và $(6,5)$", "(3, 10), (6, 5)"],
    ["3 times, 800 m", "a) 3; b) 800"], ["(5 m, 3 m)", "5; 3"], ["25%", "25"], ["1,000 and $\\frac{1}{2}$", "1000; 0.5"],
  ]) assert.ok(agrees(left, right), `${left} = ${right}`);
  for (const [left, right] of [
    ["x = 3, y = 10", "x = 10, y = 3"], ["x = 3, y = 10", "y = 3, x = 10"], ["(3, 10)", "y = 3, x = 10"],
    ["5 cats, 3 dogs", "5 dogs, 3 cats"], ["12:08:16 16/29 PM", "12:08 p.m."],
    ["(2430, 2431, 2432) + n × (4845, 4845, 4845)", "a = 2430, b = 2431, c = 2432"], ["No unique value", "10.5"],
    ["3 to 10", "3, 10"], ["5n, 3n", "5, 3"], ["3 million, 5", "3, 5"], ["x < 3, y = 10", "x = 3, y = 10"],
    ["3², 5", "3, 5"], ["5 - 3", "5, 3"], ["$\\sqrt{3}, 5$", "3, 5"], ["1.500, 2", "1.5, 2"], ["3,5; 2", "3; 5; 2"],
  ]) assert.ok(!agrees(left, right), `${left} ≠ ${right}`);
});

test("an order that cannot matter is not another answer, and one that can matter is", () => {
  const agrees = (correct: unknown, value: string, answer = {}) => checkAgrees({ correct, ...answer }, check(value));
  for (const [left, right] of [
    ["10 + 58 + 32, 20 + 36 + 44", "32 + 58 + 10, 44 + 36 + 20"], ["1 + 2 = 3", "2 + 1"],
    ["x = 3, y = 10 and x = 6, y = 5", "x = 6, y = 5 and x = 3, y = 10"], ["x = 1, x = 2", "x = 2; x = 1"],
  ]) assert.ok(agrees(left, right) && agrees(right, left), `${left} = ${right}`);
  for (const [left, right] of [
    ["10 + 58, 20 + 36", "20 + 36, 10 + 58"], ["10 + 58", "10 + 57"], ["5 - 3", "3 - 5"], ["3 × 4", "4 × 3"],
    ["x = 3, y = 10 and x = 6, y = 5", "x = 3, y = 5 and x = 6, y = 10"], ["(3, 10), (6, 5)", "(6, 5), (3, 10)"], ["5, 3", "3, 5"],
  ]) assert.ok(!agrees(left, right), `${left} ≠ ${right}`);
  const labelled = { a: "11", b: "12" };
  for (const value of ["a) 11; b) 12", "a = 11, b = 12", "11; 12"]) assert.ok(agrees(labelled, value), value);
  for (const value of ["a) 12; b) 11", "11", "12, 11"]) assert.ok(!agrees(labelled, value), value);
  assert.ok(!agrees(["4", "6"], "6, 4", { type: "multiple_input" }), "several inputs are marked by position");
});

/** Per job, the answer an explanation ends on instead of the one given. */
const contradictions: Record<string, Record<string, string>> = { "job-c1": { q1: "105", q2: "20" }, "job-c2": { q1: "105" } };

const revision = async (root: string, target: { topicId: string; quizId: string }, id: string) =>
  (await loadQuizAnswerChecks(root, target)).find(entry => entry.questionId === id)!.revision;

async function fixture(t: TestContext) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "answer-checks-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const topic = path.join(root, "content-v3", "GROUP", "topic-a");
  const quiz = path.join(topic, "quizzes", "paper");
  await fs.mkdir(path.join(quiz, "questions"), { recursive: true });
  await fs.writeFile(path.join(topic, "manifest.json"), JSON.stringify({ schemaVersion: 1, type: "topic",
    fields: { schemaVersion: 2, id: "topic-a", type: "competition", subject: "math", title: "Topic", order: 0 }, configuration: {} }));
  await fs.writeFile(path.join(quiz, "manifest.json"), JSON.stringify({ schemaVersion: 1, type: "quiz",
    fields: { schemaVersion: 2, id: "paper", topicId: "topic-a", type: "competition-paper", title: "Paper", order: 0, grade: "3", round: "main" }, configuration: {} }));
  const file = (id: string) => path.join(quiz, "questions", `${id}.json`);
  for (const [order, id] of ["q1", "q2"].entries())
    await fs.writeFile(file(id), JSON.stringify({ schemaVersion: 2, id, order, type: "competition-question", status: "reviewed",
      reviewStages: { static: true, dynamic: true }, text: { en: `Question ${id}`, vi: `Câu ${id}` }, assets: [],
      answer: { type: "input", correct: "7" }, explanation: { en: "SAVED-EN", vi: "SAVED-VI", images: [] } }));
  const read = async (id: string) => JSON.parse(await fs.readFile(file(id), "utf8"));
  const write = async (id: string, value: unknown) => {
    // Written under another name first, as an editor does, so the changed file is noticed.
    await fs.writeFile(`${file(id)}.tmp`, JSON.stringify(value));
    await fs.rename(`${file(id)}.tmp`, file(id));
  };
  const target = { topicId: "topic-a", quizId: "paper", title: "Paper" };
  const run = async (id: string, answers: Record<string, string>, whileSolving?: () => Promise<unknown>, doubts: Record<string, string> = {}, silent: string[] = [], results: Record<string, unknown> = {}) => {
    const asked: string[] = [];
    const job = { id, scope: "check-answers", context: answerCheckContext(parseAnswerCheckRequest({ title: "T", route: "", provider: "claude-code", quizzes: [target] })),
      processed: 0, succeeded: 0, failed: 0, errors: [] } as unknown as AiMigrationJob;
    const stated: Record<string, string> = whileSolving === undefined ? contradictions[id] ?? {} : {};
    const service = { answerStaticQuestion: async (input: { question: { text_en: string }; context: Record<string, unknown> }) => {
      assert.doesNotMatch(JSON.stringify(input), /SAVED|"correct"/);
      assert.deepEqual([input.context.sourceOnly, input.context.answerCheck], [true, true]);
      const question = input.question.text_en.split(" ")[1];
      asked.push(question);
      if (question === "q2") await whileSolving?.();
      if (results[question] instanceof Error) throw results[question];
      if (results[question]) return { correctChoice: "", correctValue: "", explanation: { en: "new", vi: "mới" }, model: "claude-code-cli", ...results[question] };
      if (!answers[question]) return { verdict: "needs_review", aiResponse: "Figure missing", correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model: "claude-code-cli" };
      return { correctChoice: "", correctValue: answers[question], explanation: stated[question] ? { en: `The answer is ${stated[question]}.`, vi: "" } : silent.includes(question) ? { en: "", vi: " " } : { en: `new ${question}`, vi: `mới ${question}` }, ...(doubts[question] ? { doubt: doubts[question] } : {}), model: "claude-code-cli" };
    } };
    await runAnswerChecks(job, { service, cancelled: false, paused: false } as unknown as AiMigrationRuntime, root, async () => undefined);
    assert.deepEqual(job.errors, []);
    return { asked: asked.sort(), job };
  };
  return { root, target, read, write, run };
}

test("a different result replaces the answer, keeps the old one, and is checked again next run", async t => {
  const { root, target, read, run } = await fixture(t);
  const first = await run("job-1", { q1: "7", q2: "15" });
  assert.deepEqual(first.asked, ["q1", "q2"]);
  assert.match(JSON.stringify(first.job.context.jobTasks), /1 replaced · 0 suggested · 0 not used \(explanation reaches another answer\) · 0 confirmed and applied · 0 applied, not confirmed · 1 confirmed, unchanged.*q2 replaced: 7 → 15/);
  const replaced = await read("q2");
  assert.deepEqual([replaced.status, replaced.reviewStages], ["pending", { static: false, dynamic: false }]);
  assert.deepEqual([replaced.answer.correct, replaced.explanation.en], ["15", "new q2"]);
  assert.deepEqual([replaced.staticReviewHistory[0].before.answer.correct, replaced.staticReviewHistory[0].before.explanation.en], ["7", "SAVED-EN"]);

  // Only the replaced question is checked again; every earlier version stays.
  assert.deepEqual((await run("job-2", { q2: "16" })).asked, ["q2"]);
  assert.deepEqual((await read("q2")).staticReviewHistory.map((entry: { before: { answer: { correct: string } } }) => entry.before.answer.correct), ["7", "15"]);
  const entry = (await loadQuizAnswerChecks(root, target)).find(item => item.questionId === "q2")!;
  assert.equal(entry.needsReview, true);
  assert.deepEqual(entry.versions.map(version => [version.kind, version.answer, version.applicable]),
    [["current", "16", false], ["check", "15", true], ["previous", "7", true], ["check", "16", false], ["previous", "15", true]]);

  // Going back to the first version restores it in full, and the next run checks it again.
  await applyAnswerVersion(root, target, "q2", entry.versions[2].id, await revision(root, target, "q2"));
  const restored = await read("q2");
  assert.deepEqual([restored.answer.correct, restored.explanation.en, restored.explanation.vi], ["7", "SAVED-EN", "SAVED-VI"]);
  assert.deepEqual((await run("job-3", { q2: "7" })).asked, ["q2"]);
  assert.deepEqual((await run("job-4", {})).asked, []);
});

const paramless = { paramsGeneratorTs: "() => ({})", originParamsTs: "{}", questionGeneratorTs: "() => ({ text_en: 'OLD', answer: { type: 'input', correct: '7' } })", explanationGeneratorTs: "() => ({ en: 'OLD', vi: '' })" };
const parameterized = { ...paramless, paramsGeneratorTs: "() => ({ n: QB.random.int(1, 5) })", originParamsTs: "{ n: 3 }", questionGeneratorTs: "({ n }) => ({ text_en: 'OLD', answer: { type: 'input', correct: n + 4 } })" };

test("using a version resets a dynamic version without parameters, keeps a parameterized one and creates none", async t => {
  for (const dynamic of [paramless, parameterized, undefined]) {
    const { root, target, read, write, run } = await fixture(t);
    await write("q2", { ...await read("q2"), ...(dynamic ? { dynamic, dynamicValidation: { status: "passed" } } : {}) });
    const before = await read("q2");
    // An edit made meanwhile, so the run applies nothing and the person decides.
    await run("job-1", { q1: "7", q2: "15" }, async () => write("q2", { ...before, explanation: { ...before.explanation, en: "EDITED" } }));
    assert.deepEqual([(await read("q2")).dynamic, (await read("q2")).explanation.en], [dynamic, "EDITED"]);
    const entry = (await loadQuizAnswerChecks(root, target))[1];
    await applyAnswerVersion(root, target, "q2", entry.versions[1].id, await revision(root, target, "q2"));
    const saved = await read("q2");
    assert.deepEqual([saved.answer, saved.explanation, saved.text, saved.assets, saved.status, saved.reviewStages],
      [{ ...before.answer, correct: "15" }, { en: "new q2", vi: "mới q2", images: [] }, before.text, before.assets, "pending", { static: false, dynamic: false }]);
    if (dynamic !== paramless) {
      assert.deepEqual([saved.dynamic, saved.dynamicValidation], [before.dynamic, before.dynamicValidation]);
      continue;
    }
    assert.match(saved.dynamic.questionGeneratorTs, /15/);
    assert.match(saved.dynamic.explanationGeneratorTs, /new q2/);
    assert.doesNotMatch(JSON.stringify(saved.dynamic), /OLD/);
    assert.ok(saved.dynamic.compiledJs);
    assert.equal(saved.dynamicValidation, undefined);
  }
});

test("resuming a job does not solve a question twice, and an unsolved question is left alone", async t => {
  const { root, target, read, run } = await fixture(t);
  const before = await read("q2");
  await run("job-1", { q1: "7" });
  assert.deepEqual((await run("job-1", {})).asked, []);
  assert.deepEqual(await read("q2"), before);
  const version = (await loadQuizAnswerChecks(root, target))[1].versions[1];
  assert.deepEqual([version.answer, version.note, version.applicable], ["", "Figure missing", false]);
});

test("an edit made while a question is being solved is not overwritten", async t => {
  const { root, target, read, write, run } = await fixture(t);
  await run("job-1", { q1: "7", q2: "15" }, async () => write("q2", { ...await read("q2"), answer: { type: "input", correct: "8" } }));
  assert.equal((await read("q2")).answer.correct, "8");
  assert.equal((await loadQuizAnswerChecks(root, target))[1].needsReview, false);
});

test("only the same answer on a fully reviewed question changes nothing; anything else updates static and undoes the review", async t => {
  for (const [name, dynamic] of [["no dynamic", undefined], ["without parameters", paramless], ["with parameters", parameterized]] as const)
    for (const staticReviewed of [true, false])
      for (const dynamicReviewed of dynamic ? [true, false] : [false])
        for (const answer of ["7.0", "15"]) {
          const label = `${name}, static ${staticReviewed}, dynamic ${dynamicReviewed}, answer ${answer}`;
          const { root, target, read, write, run } = await fixture(t);
          await write("q1", { ...await read("q1"), status: staticReviewed && dynamicReviewed ? "reviewed" : "pending",
            reviewStages: { static: staticReviewed, dynamic: dynamicReviewed }, ...(dynamic ? { dynamic, dynamicValidation: { status: "passed" } } : {}) });
          const before = await read("q1");
          await run("job-1", { q1: answer, q2: "7" });
          const saved = await read("q1");
          const entry = (await loadQuizAnswerChecks(root, target))[0];
          const same = answer === "7.0";
          if (same && staticReviewed && (dynamicReviewed || !dynamic)) {
            assert.deepEqual(saved, before, label);
            assert.deepEqual([entry.needsReview, entry.versions.length, entry.versions[1].outcome], [false, 2, "agrees"], label);
          } else {
            const { answer: savedAnswer, explanation, status, reviewStages, staticReviewHistory, dynamic: code, dynamicValidation, ...rest } = saved;
            const { answer: _a, explanation: _e, status: _s, reviewStages: _r, dynamic: _d, dynamicValidation: _v, ...others } = before;
            assert.deepEqual(rest, others, label);
            assert.deepEqual([savedAnswer, explanation.en, explanation.vi, status, reviewStages],
              [{ ...before.answer, correct: same ? "7" : "15" }, "new q1", "mới q1", "pending", { static: false, dynamic: false }], label);
            assert.deepEqual([staticReviewHistory[0].before.answer.correct, staticReviewHistory[0].before.explanation.en], ["7", "SAVED-EN"], label);
            assert.deepEqual([entry.needsReview, entry.versions[1].outcome, entry.versions[2].kind, entry.versions[2].explanation.en],
              [true, same ? "applied" : "replaced", "previous", "SAVED-EN"], label);
            if (dynamic === paramless) {
              assert.doesNotMatch(JSON.stringify(code), /OLD/, label);
              assert.match(code.explanationGeneratorTs, /new q1/, label);
              assert.match(code.questionGeneratorTs, same ? /7/ : /15/, label);
              assert.ok(code.compiledJs && dynamicValidation === undefined, label);
            } else assert.deepEqual([code, dynamicValidation], [before.dynamic, before.dynamicValidation], label);
          }
          // A confirmed answer is skipped from then on, even though applying the explanation undid the review.
          assert.deepEqual((await run("job-2", { q1: answer })).asked, same ? [] : ["q1"], label);
        }
});

test("on an unreviewed question a doubt does not block another answer, and is shown in the static note beside the person's own", async t => {
  const { root, target, read, write, run } = await fixture(t);
  await write("q2", { ...await read("q2"), status: "pending", reviewStages: { static: true, dynamic: false }, dynamic: parameterized, aiInstruction: { panelNotes: { static: "Mine" }, updatedAt: "2026-01-01T00:00:00.000Z" } });
  const before = await read("q1");
  const { job } = await run("job-1", { q1: "7", q2: "15" }, undefined, { q1: "Two readings", q2: "The line\nis unclear." });
  assert.match(JSON.stringify(job.context.jobTasks), /q1 has the same answer \(7\)\. The AI has a doubt: Two readings.*q2 replaced: 7 → 15\. The AI has a doubt: The line is unclear/);
  assert.deepEqual(await read("q1"), before, "a reviewed question with the same answer stays as it is");
  const saved = await read("q2");
  assert.deepEqual([saved.answer.correct, saved.aiInstruction.panelNotes.static], ["15", "Mine\nCheck answers: The line is unclear."]);
  assert.equal((await loadQuizAnswerChecks(root, target))[1].versions[1].doubt, "The line\nis unclear.");
  // The next result without a doubt takes the job's line away again.
  await run("job-2", { q2: "16" });
  assert.equal((await read("q2")).aiInstruction.panelNotes.static, "Mine");
});

test("another answer with a doubt is only suggested on a reviewed question, until a check agrees", async t => {
  for (const dynamic of [undefined, parameterized]) {
    const { root, target, read, write, run } = await fixture(t);
    // Without a dynamic version, only the static review counts.
    await write("q1", { ...await read("q1"), reviewStages: { static: true, dynamic: Boolean(dynamic) }, ...(dynamic ? { dynamic } : {}) });
    const before = await read("q1");
    const load = async () => (await loadQuizAnswerChecks(root, target))[0];
    const { job } = await run("job-1", { q1: "15", q2: "7" }, undefined, { q1: "The figure is blurred; it could be 7." });
    assert.deepEqual(await read("q1"), before);
    assert.match(JSON.stringify(job.context.jobTasks), /0 replaced · 1 suggested.*q1 is unchanged \(7\); suggested answer: 15\. The AI has a doubt: The figure is blurred/);
    assert.equal((job.context.checkCounts as { suggested: number }).suggested, 1);
    const suggested = await load();
    assert.deepEqual([suggested.suggestion, suggested.needsReview], [true, false]);
    assert.deepEqual(suggested.versions.map(version => [version.kind, version.outcome, version.answer, version.applicable, version.doubt]),
      [["current", undefined, "7", false, undefined], ["check", "suggested", "15", true, "The figure is blurred; it could be 7."]]);

    // It confirms nothing, so the next runs check it again until one agrees.
    assert.deepEqual((await run("job-2", { q1: "7" })).asked, ["q1"]);
    assert.deepEqual([await read("q1"), (await load()).suggestion], [before, false]);
    assert.deepEqual((await run("job-3", {})).asked, []);

    // A person can still use it, which sends the question back to review and to the next check.
    await applyAnswerVersion(root, target, "q1", suggested.versions[1].id, await revision(root, target, "q1"));
    const used = await read("q1");
    assert.deepEqual([used.answer.correct, used.explanation.en, used.reviewStages], ["15", "new q1", { static: false, dynamic: false }]);
    assert.deepEqual([(await load()).suggestion, (await load()).needsReview], [false, true]);
    assert.deepEqual((await run("job-4", { q1: "15" })).asked, ["q1"]);
  }
});

test("a result whose explanation reaches another answer is kept but never used, and confirms nothing", async t => {
  const { root, target, read, write, run } = await fixture(t);
  await write("q2", { ...await read("q2"), status: "pending", reviewStages: { static: false, dynamic: false } });
  const before = [await read("q1"), await read("q2")];
  // q1 is reviewed and gets another answer; q2 is unreviewed and gets the saved one.
  const { job } = await run("job-c1", { q1: "100", q2: "7" });
  assert.deepEqual([await read("q1"), await read("q2")], before);
  assert.match(JSON.stringify(job.context.jobTasks), /0 replaced · 0 suggested · 2 not used.*q1 is unchanged \(7\): the AI answered 100, but its explanation reaches 105/);
  assert.equal((job.context.checkCounts as { contradicted: number }).contradicted, 2);
  const entries = await loadQuizAnswerChecks(root, target);
  assert.deepEqual(entries.map(entry => [entry.needsReview, entry.suggestion, entry.versions.length]), [[false, false, 2], [false, false, 2]]);
  const version = entries[0].versions[1];
  assert.deepEqual([version.outcome, version.contradiction, version.applicable], ["contradicted", { stated: "105", picked: "100" }, false]);
  await assert.rejects(applyAnswerVersion(root, target, "q1", version.id, await revision(root, target, "q1")), /reaches another answer/);
  assert.deepEqual((await run("job-2", { q1: "15", q2: "7" }, undefined, { q1: "Unclear" })).asked, ["q1", "q2"]);
  // It does not hide an earlier suggestion.
  assert.deepEqual((await run("job-c2", { q1: "100" })).asked, ["q1"]);
  assert.equal((await loadQuizAnswerChecks(root, target))[0].suggestion, true);
});

test("on an unreviewed question a doubt, or the AI's own earlier answer, updates it but confirms nothing", async t => {
  const { read, write, run } = await fixture(t);
  await write("q1", { ...await read("q1"), status: "pending", reviewStages: { static: false, dynamic: false } });
  await run("job-1", { q1: "7", q2: "15" }, undefined, { q1: "Unclear" });
  assert.equal((await read("q1")).explanation.en, "new q1");
  const second = await run("job-2", { q1: "7", q2: "15" });
  assert.deepEqual(second.asked, ["q1", "q2"]);
  assert.match(JSON.stringify(second.job.context.jobTasks), /1 confirmed and applied · 1 applied, not confirmed.*q2 has the same answer \(15\)/);
  assert.deepEqual((await run("job-3", { q2: "15" })).asked, ["q2"]);
  await write("q2", { ...await read("q2"), status: "reviewed", reviewStages: { static: true, dynamic: true } });
  const reviewed = await read("q2");
  assert.deepEqual((await run("job-4", { q2: "15" })).asked, ["q2"]);
  assert.deepEqual(await read("q2"), reviewed);
  assert.deepEqual((await run("job-5", {})).asked, []);
});

test("no answer changes nothing on an unreviewed question, and a missing explanation keeps the saved one", async t => {
  const { read, write, run } = await fixture(t);
  await write("q1", { ...await read("q1"), status: "pending", reviewStages: { static: false, dynamic: false } });
  const before = await read("q1");
  await run("job-1", { q2: "15" }, undefined, {}, ["q2"]);
  assert.deepEqual(await read("q1"), before);
  const saved = await read("q2");
  assert.deepEqual([saved.answer.correct, saved.explanation.en, saved.explanation.vi, saved.reviewStages.static], ["15", "SAVED-EN", "SAVED-VI", false]);
});

test("checks saved under earlier rules still load, show and count as before", async t => {
  const { root, target, read, write, run } = await fixture(t);
  await run("job-1", { q1: "7", q2: "15" }, async () => write("q2", { ...await read("q2"), explanation: { en: "EDITED", vi: "SAVED-VI", images: [] } }));
  const file = path.join(root, "content-v3", "GROUP", "topic-a", "quizzes", "paper", "answer-checks", "q2.json");
  const stored = JSON.parse(await fs.readFile(file, "utf8"));
  await write("q2", { ...await read("q2"), status: "pending", reviewStages: { static: false, dynamic: false } });
  for (const [outcome, value, needsReview] of [["held", "15", true], ["unsure", "15", true], ["unconfirmed", "7", false]] as const) {
    await fs.writeFile(file, JSON.stringify({ ...stored, checks: [{ ...stored.checks[0], outcome, correctValue: value, doubt: "Unclear" }] }));
    const entry = (await loadQuizAnswerChecks(root, target))[1];
    assert.deepEqual([entry.needsReview, entry.versions.length, entry.versions[1].outcome, entry.versions[1].answer, entry.versions[1].applicable],
      [needsReview, 2, outcome, value, true]);
  }
  assert.deepEqual((await run("job-2", { q2: "7" })).asked, ["q2"]);
});

test("a version from before the question changed can still be used while it fits", async t => {
  const { root, target, read, write, run } = await fixture(t);
  await run("job-1", { q1: "15" });
  const versions = async (id = "q1") => (await loadQuizAnswerChecks(root, target)).find(entry => entry.questionId === id)!.versions;
  const seen = await revision(root, target, "q1");
  await write("q1", { ...await read("q1"), status: "reviewed", reviewStages: { static: true, dynamic: true }, text: { en: "Question q1 edited", vi: "Câu q1" }, answer: { type: "input", correct: "9" } });
  const [, check, previous] = await versions();
  for (const version of [check, previous]) assert.deepEqual([version.outdated, version.applicable, version.blocked, version.option], [true, true, undefined, undefined]);
  // The page still shows the question as it was before the edit.
  await assert.rejects(applyAnswerVersion(root, target, "q1", check.id, seen), /changed while this page was open/);
  assert.equal((await read("q1")).answer.correct, "9");
  await applyAnswerVersion(root, target, "q1", check.id, await revision(root, target, "q1"));
  const used = await read("q1");
  assert.deepEqual([used.answer.correct, used.explanation.en, used.text.en, used.reviewStages], ["15", "new q1", "Question q1 edited", { static: false, dynamic: false }]);
  assert.equal(used.staticReviewHistory.at(-1).before.answer.correct, "9");
  // A question that now has options can't take a typed answer.
  await write("q1", { ...used, answer: { type: "multiple_choice", choices: { A: "9", B: "15" }, correct: "A" } });
  assert.deepEqual((await versions()).slice(1).map(version => [version.applicable, version.blocked]), [[false, "type"], [false, "type"]]);
  await assert.rejects(applyAnswerVersion(root, target, "q1", check.id, await revision(root, target, "q1")), /between choices and a typed answer/);
});

test("an older version warns when its letter means another option now, and is refused when the option is gone", async t => {
  const { root, target, read, write } = await fixture(t);
  const base = await read("q1");
  const file = path.join(root, "content-v3", "GROUP", "topic-a", "quizzes", "paper", "answer-checks", "q1.json");
  await fs.mkdir(path.dirname(file), { recursive: true });
  const check = { id: "c1", jobId: "j", checkedAt: "2026-12-24T00:00:00.000Z", model: "codex-cli", contentHash: "older", outcome: "replaced",
    previous: { correct: "A", explanation: { en: "old", vi: "cũ" } }, correctChoice: "B", correctValue: "12", explanation: { en: "The answer is 12.", vi: "Đáp án là 12." } };
  const view = async (choices: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
    await write("q1", { ...base, answer: { type: "multiple_choice", choices, correct: "C" } });
    await fs.writeFile(file, JSON.stringify({ schemaVersion: 1, questionId: "q1", checks: [{ ...check, ...extra }] }));
    return (await loadQuizAnswerChecks(root, target))[0].versions.slice(1).map(({ applicable, blocked, option }) => ({ applicable, blocked, option }));
  };
  const asked = { choices: { A: "10", B: "12", C: "14" } };
  const fits = { applicable: true, blocked: undefined, option: undefined };
  assert.deepEqual(await view({ A: "10", B: "$12$", C: "15" }, asked), [fits, fits]);
  assert.deepEqual(await view({ A: "12", B: "10", C: "14" }, asked),
    [{ ...fits, option: { key: "B", was: "12", now: "10" } }, { ...fits, option: { key: "A", was: "10", now: "12" } }]);
  // Without the options of that time, a check still has its own value and the replaced version has only its letter.
  assert.deepEqual(await view({ A: "12", B: "10", C: "14" }),
    [{ ...fits, option: { key: "B", was: "12", now: "10" } }, { ...fits, option: { key: "A", now: "12" } }]);
  assert.deepEqual(await view({ A: "10", C: "14" }, asked), [{ applicable: false, blocked: "option", option: undefined }, fits]);
  await assert.rejects(applyAnswerVersion(root, target, "q1", "c1", await revision(root, target, "q1")), /no longer has the option/);
  // One that contradicts its own explanation stays out, whatever the options are now.
  assert.equal((await view({ A: "10", B: "12", C: "14" }, { ...asked, explanation: { en: "The answer is 14.", vi: "" } }))[0].applicable, false);
});

test("the options of an earlier question are found in its review history", async t => {
  const { root, target, read, write, run } = await fixture(t);
  const file = path.join(root, "content-v3", "GROUP", "topic-a", "quizzes", "paper", "answer-checks", "q1.json");
  await run("job-1", { q1: "15" });
  const stored = JSON.parse(await fs.readFile(file, "utf8"));
  const { contentHash } = stored.checks[0];
  const question = await read("q1");
  const { answerCheckContentHash } = await import("../src/features/ai/main/answer-check-store.js");
  const before = { text: question.text, assets: [], answer: { type: "multiple_choice", choices: { A: "10", B: "12" }, correct: "A" }, explanation: question.explanation };
  assert.notEqual(answerCheckContentHash({ ...question, ...before }), contentHash);
  const now = { ...before, answer: { ...before.answer, choices: { A: "12", B: "10" } } };
  await write("q1", { ...question, ...now, staticReviewHistory: [{ id: "h", changedAt: "2026-12-24T00:00:00.000Z", before, after: now }] });
  await fs.writeFile(file, JSON.stringify({ ...stored, checks: [{ ...stored.checks[0], contentHash: answerCheckContentHash({ ...question, ...before }),
    previous: { correct: "A", explanation: { en: "old", vi: "" } }, correctChoice: "B", correctValue: "12" }] }));
  assert.deepEqual((await loadQuizAnswerChecks(root, target))[0].versions.slice(1).map(version => version.option),
    [{ key: "B", was: "12", now: "10" }, { key: "A", was: "10", now: "12" }]);
});

test("a result the question can't take is kept with its reason and never used, reviewed or not", async t => {
  const refused = (result: Record<string, unknown>) => new RejectedProposalError("refused", { reasons: ["refused"], result: { correctChoice: "", model: "m", ...result } as never });
  const choices = { type: "text_choice", choices: { A: "7", B: "15" }, correct: "A" };
  const cases: Array<[string, Record<string, unknown>, unknown, string]> = [
    ["option", choices, { correctValue: "20" }, "20"],
    ["option", choices, { correctChoice: "F", correctValue: "20" }, "F"],
    ["answer", choices, { correctValue: " " }, ""],
    ["values", { type: "input", correct: { a: "11", b: "12" } }, { correctValue: "11" }, "11"],
    ["explanation", { type: "input", correct: "7" }, refused({ correctValue: "7", explanation: { en: "a", vi: "b" } }), "7"],
    ["incomplete", { type: "input", correct: "7" }, refused({ correctValue: "15", explanation: { en: "a", vi: "" } }), "15"],
  ];
  for (const [problem, answer, result, shown] of cases) for (const reviewed of [true, false]) {
    const { root, target, read, write, run } = await fixture(t);
    await write("q1", { ...await read("q1"), answer, status: reviewed ? "reviewed" : "pending", reviewStages: { static: reviewed, dynamic: reviewed } });
    const before = await read("q1");
    const { job } = await run("job-1", { q2: "7" }, undefined, {}, [], { q1: result });
    assert.deepEqual(await read("q1"), before, problem);
    const entry = (await loadQuizAnswerChecks(root, target))[0];
    const version = entry.versions[1];
    assert.deepEqual([version.outcome, version.problem, version.answer, version.applicable, entry.needsReview, entry.changedAnswer],
      ["unusable", problem, shown, false, false, false], problem);
    assert.ok(version.explanation.en, problem);
    assert.equal((job.context.checkCounts as { unusable: number }).unusable, 1);
    await assert.rejects(applyAnswerVersion(root, target, "q1", version.id, entry.revision), /can't be used/);
    assert.deepEqual((await run("job-2", { q1: "7" }, undefined, {}, [], { q1: result })).asked, ["q1"], "the next run tries again");
  }
});

test("a question whose newest answer differs stays highlighted after its review, until a check agrees", async t => {
  const { root, target, read, write, run } = await fixture(t);
  const changed = async () => (await loadQuizAnswerChecks(root, target)).map(entry => entry.changedAnswer);
  await run("job-1", { q1: "15", q2: "15" }, undefined, { q1: "Unclear" });
  assert.deepEqual(await changed(), [true, true], "suggested and replaced");
  await write("q2", { ...await read("q2"), status: "reviewed", reviewStages: { static: true, dynamic: true } });
  assert.deepEqual(await changed(), [true, true]);
  await run("job-2", { q2: "15" });
  assert.deepEqual(await changed(), [true, false], "an unsolved run says nothing about the answer");
  await run("job-3", { q1: "7.0" });
  assert.deepEqual(await changed(), [false, false]);
});

test("labelled and separate inputs get every value of a new answer", async t => {
  const { read, write, run } = await fixture(t);
  await write("q1", { ...await read("q1"), answer: { type: "input", correct: { a: "11", b: "12" } } });
  await write("q2", { ...await read("q2"), answer: { type: "multiple_input", inputs: [{ correct: "4", label_en: "Figure 1" }, { correct: "6" }], correct: ["4", "6"] } });
  await run("job-1", { q1: "a) 11; b) 13", q2: "4, 7" });
  assert.deepEqual((await read("q1")).answer.correct, { a: "11", b: "13" });
  assert.deepEqual((await read("q2")).answer, { type: "multiple_input", inputs: [{ correct: "4", label_en: "Figure 1" }, { correct: "7" }], correct: ["4", "7"] });
});
