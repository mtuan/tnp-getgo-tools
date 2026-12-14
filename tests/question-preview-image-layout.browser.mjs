// Run against the active renderer: node tests/question-preview-image-layout.browser.mjs
// Non-visual DOM checks; final visual review remains with the user.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
try {
  const page = await browser.newPage();
  await page.goto(process.env.GETGO_RENDERER_URL || "http://localhost:5174");
  const results = await page.evaluate(async (root) => {
    const base = `/@fs${root}/`;
    const reactModule = await import(base + "node_modules/.vite/deps/react.js");
    const React = reactModule.default ?? reactModule;
    const domModule = await import(base + "node_modules/.vite/deps/react-dom_client.js");
    const createRoot = domModule.createRoot ?? domModule.default.createRoot;
    const { PreviewAsset } = await import(base + "src/shared/ui/QuestionPreview.tsx");
    window.getgo = { readQuizAsset: async () => "data:image/svg+xml," + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="215" height="285"><rect width="215" height="285" fill="white"/><path d="M0 284H214" stroke="black"/></svg>') };
    const host = document.createElement("div");
    document.body.replaceChildren(host);
    const renderer = createRoot(host);
    const results = [];
    for (const theme of ["light", "dark"]) for (const width of [40, 400]) {
      document.documentElement.dataset.theme = theme;
      for (const mode of ["body", "choice", "inline"]) {
        const reference = "asset:net.png?width=75&height=98&size=custom";
        const asset = React.createElement(PreviewAsset, { key: `${theme}-${width}-${mode}`, manifestPath: "/quiz/quiz.json",
          value: reference, alt: "Cube net / Hình khai triển", inline: mode === "inline", onClick: () => {} });
        renderer.render(React.createElement("div", { className: "question-preview", style: { width } },
          React.createElement("div", { className: mode === "choice" ? "question-preview-choices" : "question-preview-images" },
            React.createElement("div", { className: "question-preview-image" }, asset))));
        for (let attempt = 0; attempt < 100; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 10));
          if (host.querySelector("img.is-loaded")) break;
        }
        const image = host.querySelector("img.is-loaded");
        if (!image) throw Error("Preview image did not load");
        const box = image.closest(".question-preview-asset");
        results.push({ theme, width, mode, image: image.getBoundingClientRect().toJSON(),
          box: box.getBoundingClientRect().toJSON(), radius: getComputedStyle(box).borderRadius });
      }
    }
    const svg = await window.getgo.readQuizAsset();
    const renderAsset = (manifestPath, value) => renderer.render(React.createElement(PreviewAsset, {
      manifestPath, value, alt: "Question diagram",
    }));
    const waitFor = async (selector, accept = () => true) => {
      for (let attempt = 0; attempt < 100; attempt++) {
        const element = host.querySelector(selector);
        if (element && accept(element)) return element;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      throw Error(`Expected ${selector} after updating the question preview`);
    };
    renderAsset("/quiz/quiz.json", svg);
    const initial = await waitFor("img.is-loaded");
    renderAsset("/next-quiz/quiz.json", svg);
    await waitFor("img.is-loaded", (image) => image !== initial && !host.querySelector(".mini-spinner"));
    renderAsset("/next-quiz/quiz.json", "data:image/png;base64,AAAA");
    await waitFor(".question-preview-asset-error");
    if (host.querySelector(".mini-spinner")) throw Error("Image failure left the spinner running");
    renderer.unmount();
    return results;
  }, process.cwd());
  for (const { image, box, radius, ...state } of results) {
    const context = JSON.stringify(state);
    assert.ok(image.bottom <= box.bottom + .02, `Bottom edge clipped: ${context}`);
    assert.ok(image.top >= box.top - .02 && image.left >= box.left - .02 && image.right <= box.right + .02, context);
    assert.ok(Math.abs(image.width / image.height - 75 / 98) < .001, `PDF display ratio changed: ${context}`);
    assert.equal(radius, "0px", `Artwork corners cropped: ${context}`);
  }
  console.log(`Passed ${results.length} image-boundary checks across body, choice, inline, narrow/full and light/dark states.`);
} finally {
  await browser.close();
}
