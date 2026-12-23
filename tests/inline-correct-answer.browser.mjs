// Run against the active Tools renderer: the answer must not move or change size when inline edit opens.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const cases = [
  { name: "single", answer: { type: "input", correct: "2" }, typed: ["1/3"], expected: { type: "input", correct: "1/3" } },
  { name: "unit", answer: { type: "input", correct: "2", unit: "cm" }, typed: ["1/3"], expected: { type: "input", correct: "1/3", unit: "cm" } },
  { name: "empty", answer: { type: "input", correct: "" }, typed: ["1/3"], expected: { type: "input", correct: "1/3" } },
  { name: "parts", answer: { type: "multiple_input", correct: ["1", "2"], inputs: [{ question_en: "First", correct: "1" }, { question_en: "Second", correct: "2" }] },
    typed: ["7", "1/3"], expected: { type: "multiple_input", correct: ["7", "1/3"], inputs: [{ question_en: "First", correct: "7" }, { question_en: "Second", correct: "1/3" }] } },
  { name: "list", answer: { type: "multiple_answer", correct: ["1", "2"] }, typed: ["4; 5; 6"], expected: { type: "multiple_answer", correct: ["4", "5", "6"] } },
];
try {
  await Promise.all(cases.map(async ({ name, answer, typed, expected }) => {
    const page = await browser.newPage({ viewport: { width: 700, height: 600 } });
    await page.goto(process.env.GETGO_RENDERER_URL || "http://localhost:5174");
    await page.evaluate(async ({ root, answer }) => {
      const base = `/@fs${root}/`;
      const reactModule = await import(base + "node_modules/.vite/deps/react.js");
      const React = reactModule.default ?? reactModule;
      const domModule = await import(base + "node_modules/.vite/deps/react-dom_client.js");
      const createRoot = domModule.createRoot ?? domModule.default.createRoot;
      const { QuizStaticReviewPanel } = await import(base + "src/features/topics/pages/quiz-manager/QuizStaticReviewPanel.tsx");
      const { ToastProvider } = await import(base + "src/shared/ui/Toast.tsx");
      const { questionService } = await import(base + "src/features/quiz-editor/components/question-service.ts");
      const { default: { quizCompare: copy } } = await import(base + "src/shared/localization/en.json?import");
      window.getgo = {};
      const record = { question_no: 6, text_en: "Find x.", answer };
      const host = document.createElement("div");
      document.body.replaceChildren(host);
      createRoot(host).render(React.createElement(ToastProvider, null, React.createElement(QuizStaticReviewPanel, {
        locale: "en", record, preview: questionService.loadStatic(record), manifestPath: "/quiz/manifest.json",
        hasSourcePdf: false, supportedLanguages: ["en"], aiContext: {}, aiRoute: "/q6", copy,
        loadAnswerJobs: async () => ({ jobs: [] }), reviewPending: false, reviewDisabled: false, onLocateQuestion() {},
        async onSave(next) { window.savedAnswer = next.answer; },
      })));
    }, { root: process.cwd(), answer });
    const boxes = page.locator(".question-preview-correct-answer");
    await boxes.first().waitFor();
    // Sizes, text position inside the box, and font: page position is left out because the images row above can differ.
    const measure = () => boxes.evaluateAll(elements => elements.map(box => {
      const origin = box.getBoundingClientRect();
      const strong = box.querySelector("strong");
      const range = document.createRange();
      range.selectNodeContents(strong);
      const relative = rect => [rect.left - origin.left, rect.top - origin.top, rect.width, rect.height].map(value => Math.round(value * 10) / 10);
      const inner = strong.querySelector("span") ?? strong;
      const { font, letterSpacing, color } = getComputedStyle(inner);
      return { box: [origin.width, origin.height], text: strong.textContent ? relative(range.getBoundingClientRect()) : null,
        label: relative(box.querySelector("span").getBoundingClientRect()), font, letterSpacing, color, y: origin.top };
    }));
    const shot = async state => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${state}.png` }); };
    const view = await measure();
    await shot("view");
    await page.getByRole("button", { name: "Edit question", exact: true }).click();
    const fields = page.locator(".question-preview-inline-answer");
    await fields.first().waitFor();
    const edit = await measure();
    await fields.first().click();
    const focused = await measure();
    await shot("edit");
    const inside = states => states.map(({ y: _y, ...rest }) => rest);
    assert.deepEqual(inside(edit), inside(view), `${name}: edit differs from view`);
    assert.deepEqual(focused, edit, `${name}: focusing moved the answer`);
    if (view[0].y !== edit[0].y) console.log(`${name}: box top ${view[0].y} in view, ${edit[0].y} in edit`);
    for (const [index, text] of typed.entries()) {
      await fields.nth(index).click();
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.press("Backspace");
      await page.keyboard.type(text);
      await page.keyboard.press("Enter");
      assert.equal(await fields.nth(index).textContent(), text);
    }
    await page.getByRole("button", { name: "Save quick edits", exact: true }).click();
    await page.waitForFunction(() => window.savedAnswer);
    assert.deepEqual(await page.evaluate(() => window.savedAnswer), expected, name);
    console.log(`${name}: same look, saved as typed`);
  }));
} finally {
  await browser.close();
}
