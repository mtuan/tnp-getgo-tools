// Run against the active Tools renderer.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
try {
  const page = await browser.newPage();
  await page.goto(process.env.GETGO_RENDERER_URL || "http://localhost:5174");
  await page.evaluate(async (root) => {
    const base = `/@fs${root}/`;
    const reactModule = await import(base + "node_modules/.vite/deps/react.js");
    const React = reactModule.default ?? reactModule;
    const domModule = await import(base + "node_modules/.vite/deps/react-dom_client.js");
    const createRoot = domModule.createRoot ?? domModule.default.createRoot;
    const { QuizStaticReviewPanel } = await import(base + "src/features/topics/pages/quiz-manager/QuizStaticReviewPanel.tsx");
    const { ToastProvider } = await import(base + "src/shared/ui/Toast.tsx");
    const { serializeInlineEditable } = await import(base + "src/shared/ui/QuestionPreview.tsx");
    const { questionService } = await import(base + "src/features/quiz-editor/components/question-service.ts");
    const { default: { quizCompare: copy } } = await import(base + "src/shared/localization/en.json?import");
    window.readInlineDraft = serializeInlineEditable;
    window.getgo = { readQuizAsset: async () => "data:image/svg+xml," + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><rect width="50" height="50"/></svg>') };
    const record = {
      question_no: 7,
      text_en: "The area is #math:" + JSON.stringify({ latex: "x^2", inline: true }) + "#.",
      text_vn: "Đây là một phần nhỏ của bảng cửu chương.",
      image_datas: ["asset:figure.png"],
      answer: { type: "input", correct: "54" },
    };
    const host = document.createElement("div");
    document.body.replaceChildren(host);
    createRoot(host).render(React.createElement(ToastProvider, null,
      React.createElement(QuizStaticReviewPanel, {
        key: "test", locale: "en", record, preview: questionService.loadStatic(record),
        manifestPath: "/quiz/manifest.json", hasSourcePdf: false, supportedLanguages: ["en", "vi"],
        aiContext: {}, aiRoute: "/q7", copy, loadAnswerJobs: async () => ({ jobs: [] }),
        reviewPending: false, reviewDisabled: false, onLocateQuestion() {},
        async onSave(next) { window.savedInlineDraft = next; },
      }),
    ));
  }, process.cwd());

  for (const [name, property, marker] of [
    ["Vietnamese question", "text_vn", "![Hình](asset:figure.png)"],
    ["English question", "text_en", "![Figure](asset:figure.png)"],
  ]) {
    await page.getByRole("button", { name: "Edit question", exact: true }).click();
    const textbox = page.getByRole("textbox", { name, exact: true });
    await textbox.click();
    const field = textbox.and(page.locator('[contenteditable="true"]'));
    await field.waitFor();
    await field.evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
    });
    const initial = await field.evaluate(element => window.readInlineDraft(element));
    assert.ok(initial.length > 0);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    assert.equal(await field.evaluate(element => window.readInlineDraft(element)), `${initial}\n\n`);
    await page.getByRole("button", { name: "Question image 1 actions", exact: true }).click();
    assert.equal(await field.evaluate(element => window.readInlineDraft(element)), `${initial}\n\n`);
    await page.getByText("Insert inline image", { exact: true }).click();
    assert.equal(await field.evaluate(element => window.readInlineDraft(element)), `${initial}\n\n${marker}`);
    await page.getByRole("button", { name: "Save quick edits", exact: true }).click();
    const saved = await page.evaluate(field => window.savedInlineDraft[field], property);
    assert.equal(saved, `${initial}\n${marker}`);
  }
  console.log("Inline image edit preserves blank lines through blur and insertion, then normalizes them on save.");
} finally {
  await browser.close();
}
