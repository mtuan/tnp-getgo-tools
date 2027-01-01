// Run with GetGo Tools' dev server on: node tests/question-test-language.browser.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome", headless: true });
const cases = [
  { name: "labels", answer: { type: "multiple_input", correct: ["13", "11"], inputs: [
    { correct: "13", inputType: "number", label_en: "First box", label_vn: "Hộp 1" }, { correct: "11", inputType: "number", label_en: "Second box", label_vn: "Hộp 2" }] },
    selector: ".question-test-label", en: ["First box", "Second box"], vi: ["Hộp 1", "Hộp 2"], both: ["First box / Hộp 1", "Second box / Hộp 2"] },
  { name: "rows", answer: { type: "multiple_input", correct: ["red", "blue"], inputs: [
    { correct: "red", inputType: "text", label_en: "First box", label_vn: "Hộp 1" }, { correct: "blue", inputType: "text", label_en: "Second box", label_vn: "Hộp 2" }] },
    selector: ".question-test-label", en: ["First box", "Second box"], vi: ["Hộp 1", "Hộp 2"], both: ["First box / Hộp 1", "Second box / Hộp 2"] },
  { name: "items", answer: { type: "multiple_answer", inputType: "text", correct: ["egg"], options: [{ value: "egg", text_en: "egg", text_vn: "trứng" }, { value: "hen", text_en: "hen", text_vn: "gà" }] },
    selector: ".question-test-pick button", en: ["egg", "hen"], vi: ["trứng", "gà"], both: ["egg / trứng", "hen / gà"] },
  { name: "choices", answer: { type: "text_choice", correct: "A", choices: { A: "red", B: "blue" }, choices_vn: { A: "đỏ", B: "xanh" } },
    selector: "[data-choice-content]", en: ["red", "blue"], vi: ["đỏ", "xanh"], both: ["red đỏ", "blue xanh"] },
];
try {
  await Promise.all(cases.flatMap(test => ["normal", "phone"].map(async size => {
    const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
    await page.goto(process.env.GETGO_RENDERER_URL || "http://localhost:5174");
    await page.evaluate(async ({ root, answer, size }) => {
      localStorage.setItem("getgo-tools:preference:question-test-size", JSON.stringify(size));
      localStorage.setItem("getgo-tools:preference:question-test-language", JSON.stringify("both"));
      const base = `/@fs${root}/`;
      const reactModule = await import(base + "node_modules/.vite/deps/react.js");
      const React = reactModule.default ?? reactModule;
      const domModule = await import(base + "node_modules/.vite/deps/react-dom_client.js");
      const createRoot = domModule.createRoot ?? domModule.default.createRoot;
      const { QuestionTestDialog } = await import(base + "src/features/quiz-editor/components/QuestionTestButton.tsx");
      const { questionService } = await import(base + "src/features/quiz-editor/components/question-service.ts");
      window.getgo = {};
      const record = { question_no: 28, text_en: "How many?", text_vn: "Bao nhiêu?", answer };
      const host = document.createElement("div");
      document.body.replaceChildren(host);
      createRoot(host).render(React.createElement(QuestionTestDialog, { locale: "vi", record, question: questionService.loadStatic(record).question,
        manifestPath: "/quiz/manifest.json", supportedLanguages: ["en", "vi"], onClose() {} }));
    }, { root: process.cwd(), answer: test.answer, size });
    const shown = page.locator(test.selector);
    await shown.first().waitFor();
    for (const [index, language] of ["en", "vi", "both"].entries()) {
      await page.locator(".question-test-language > button").nth(index).click();
      const found = await shown.evaluateAll(elements => elements.map(element => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const tops = [], styles = new Set();
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.data.trim()) continue;
          const range = document.createRange(); range.selectNodeContents(node);
          tops.push(...[...range.getClientRects()].map(rect => Math.round(rect.top)));
          styles.add(getComputedStyle(node.parentElement).fontStyle);
        }
        return { text: element.innerText.replace(/\s+/g, " ").trim(), spread: Math.max(...tops) - Math.min(...tops), styles: [...styles] };
      }));
      const where = `${test.name}, ${size}, ${language}`;
      assert.deepEqual(found.map(({ text }) => text), test[language], where);
      for (const { spread, styles } of found) {
        // Options keep the Vietnamese text on a line of its own, as the GetGo app does.
        if (test.name !== "choices") assert.ok(spread <= 3, `${where}: on one line, not ${spread} px apart`);
        assert.deepEqual(styles, language === "both" ? ["normal", "italic"] : ["normal"], where);
      }
      const overflow = await page.locator(".question-test-dialog footer").evaluate(footer => footer.scrollWidth - footer.clientWidth);
      assert.ok(overflow <= 0, `${where}: the footer is ${overflow} px too narrow`);
    }
    await page.close();
  })));
  console.log("The tested question shows each language as chosen.");
} finally { await browser.close(); }
