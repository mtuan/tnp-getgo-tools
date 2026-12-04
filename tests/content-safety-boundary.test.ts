import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("question saves and reviews do not run content-safety confirmation", async () => {
  const editorSources = await Promise.all([
    "src/features/v2/pages/V2StaticQuestionEditPage.tsx",
    "src/features/v2/pages/V2DynamicQuestionEditPage.tsx",
    "src/features/topics/pages/quiz-manager/ActiveQuestionPage.tsx",
    "src/features/topics/pages/quiz-manager/QuizOverviewPage.tsx",
    "src/features/topics/pages/quiz-manager/QuizPage.tsx",
    "src/features/topics/pages/quiz-manager/ManagerHeaderControls.tsx",
    "src/features/topics/components/MarketplaceStateCell.tsx",
  ].map(source));
  for (const contents of editorSources) {
    assert.doesNotMatch(contents, /confirmContentSafetyReview|inspectContentSafety/);
  }
});

test("quiz publishing retains the repository content-safety gate", async () => {
  const bootstrap = await source("src/app/main/bootstrap.ts");
  assert.match(bootstrap, /await assertRepositoryContentSafe\(current\.repositoryPath, `Quiz/);
  assert.match(bootstrap, /return publishJobs\.track\(/);
  assert.ok(bootstrap.indexOf("await assertRepositoryContentSafe(current.repositoryPath, `Quiz")
    < bootstrap.indexOf("return publishJobs.track("));
});
