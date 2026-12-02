// Run against the active renderer: node tests/question-asset-input.browser.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
try {
  const page = await browser.newPage();
  await page.goto(process.env.GETGO_RENDERER_URL || "http://localhost:5174");
  await page.evaluate(async root => {
    const base = `/@fs${root}/`;
    const reactModule = await import(base + "node_modules/.vite/deps/react.js");
    const React = reactModule.default ?? reactModule;
    const domModule = await import(base + "node_modules/.vite/deps/react-dom_client.js");
    const createRoot = domModule.createRoot ?? domModule.default.createRoot;
    const { QuestionAssetInput } = await import(base + "src/shared/ui/QuestionAssetInput.tsx");
    const { Input } = await import(base + "src/shared/ui/Input.tsx");
    const host = document.createElement("div");
    document.body.replaceChildren(host);
    const renderer = createRoot(host);
    window.assetChanges = [];
    window.assetSaveCalls = 0;
    window.getgo = {
      readQuizAsset: async () => "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'),
      saveQuizAsset: async () => ({ reference: `asset:replacement-${++window.assetSaveCalls}.png`, preview: "" }),
    };
    window.mountAssetField = (value, label, width, disabled = false) => {
      function Harness() {
        const [reference, setReference] = React.useState(value);
        return React.createElement("div", { style: { width } },
          React.createElement(QuestionAssetInput, { manifestPath: "/quiz/quiz.json", suggestedName: "figure", value: reference,
            label, disabled, onChange: next => { window.assetChanges.push(next); setReference(next); } }),
          React.createElement(Input, { "aria-label": "Default input", value: "Default", readOnly: true }));
      }
      renderer.render(React.createElement(Harness, { key: `${label}-${width}-${disabled}` }));
    };
  }, process.cwd());
  const value = `asset:page-001-${"long-reference-".repeat(35)}.png?width=106.669&height=116.025&size=custom`;
  let cases = 0;
  for (const theme of ["light", "dark"]) for (const width of [240, 600]) for (const label of ["Question image", "Hình ảnh câu hỏi"]) {
    await page.evaluate(({ theme, width, value, label }) => {
      document.documentElement.dataset.theme = theme;
      window.mountAssetField(value, label, width);
    }, { theme, width, value, label });
    const input = page.getByRole("textbox", { name: label, exact: true });
    await input.click();
    await input.press("Meta+A");
    const selection = await input.evaluate(element => ({ focused: document.activeElement === element,
      readonly: element.readOnly, start: element.selectionStart, end: element.selectionEnd }));
    assert.deepEqual(selection, { focused: true, readonly: true, start: 0, end: value.length });
    await input.press("ArrowRight");
    assert.ok(await input.evaluate(element => element.scrollLeft > 0), "Long references must scroll to their end");
    await input.press("x");
    assert.equal(await input.inputValue(), value);
    assert.equal(await page.evaluate(() => window.assetChanges.length), 0);
    assert.notEqual(await page.getByRole("textbox", { name: "Default input", exact: true }).evaluate(element => getComputedStyle(element).borderStyle), "none");
    cases++;
  }
  const input = page.getByRole("textbox", { name: "Hình ảnh câu hỏi", exact: true });
  await input.evaluate(element => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array([137, 80, 78, 71])], "pasted.png", { type: "image/png" }));
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true }));
  });
  await page.waitForFunction(() => window.assetChanges.at(-1) === "asset:replacement-1.png");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Browse Hình ảnh câu hỏi", exact: true }).click();
  await (await chooser).setFiles({ name: "selected.png", mimeType: "image/png", buffer: Buffer.from([137, 80, 78, 71]) });
  await page.waitForFunction(() => window.assetChanges.at(-1) === "asset:replacement-2.png");
  await page.getByRole("button", { name: "Remove Hình ảnh câu hỏi", exact: true }).click();
  assert.equal(await input.inputValue(), "");
  console.log(`Passed ${cases} long-reference selection/scrolling cases and image paste, browse, and remove checks.`);
} finally {
  await browser.close();
}
