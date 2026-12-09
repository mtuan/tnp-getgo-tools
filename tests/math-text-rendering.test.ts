import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("Markdown explanations render loose and nested lists without recursive wrappers", () => {
  // Bound the process: a regression blocks synchronous React rendering and
  // cannot be interrupted by a test timeout on the same JavaScript thread.
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    import path from 'node:path';
    import { createServer } from 'vite';
    import { createElement } from 'react';
    import { renderToStaticMarkup } from 'react-dom/server';
    const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
    try {
      const { MathText } = await server.ssrLoadModule(path.resolve('src/shared/ui/MathText.tsx'));
      for (const conclusion of ['Therefore, choose **C**.', 'Vậy chọn **C**.']) {
        const html = renderToStaticMarkup(createElement(MathText, {
          markdown: true,
          value: '1. Add the ages: 2 + 4 + 5 + 6 + 8 + 10 = 35.\\n'
            + '2. Subtract: 35 - 22 = 13.\\n3. Find the pair: 5 + 8 = 13.\\n\\n   ' + conclusion,
        }));
        assert.equal((html.match(/<li>/g) ?? []).length, 3);
        assert.ok(html.includes('35 - 22 = 13'));
        assert.ok(html.includes('<strong>'));
        assert.ok(html.includes(conclusion.split(' **')[0]));
        assert.ok(html.length < 5000);
      }
      const nested = renderToStaticMarkup(createElement(MathText, {
        markdown: true, value: '- Parent\\n\\n  - Nested **value** $x+1$\\n\\n  End.',
      }));
      assert.equal((nested.match(/<li>/g) ?? []).length, 2);
      assert.ok(nested.includes('katex'));
      assert.ok(nested.includes('End.'));
      const tight = renderToStaticMarkup(createElement(MathText, {
        markdown: true, value: '- First **value**\\n- Second',
      }));
      assert.equal((tight.match(/<li>/g) ?? []).length, 2);
      assert.ok(tight.includes('First'));
      assert.ok(tight.includes('Second'));
      const loose = renderToStaticMarkup(createElement(MathText, {
        markdown: true,
        value: '1. First item.\\n2. Second item.\\n\\n   Therefore, done.',
      }));
      assert.ok(!loose.includes('<li><span class="getgo-text-preserve-lines">\\n</span>'));
      assert.ok(loose.includes('<li><p><span class="getgo-text-preserve-lines">First item.'));
    } finally { await server.close(); }
  `], { cwd: process.cwd(), encoding: "utf8", timeout: 15_000, maxBuffer: 1_000_000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
