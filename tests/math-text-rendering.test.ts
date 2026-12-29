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
      const { questionService } = await server.ssrLoadModule(path.resolve('src/features/quiz-editor/components/question-service.ts'));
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
      const dollars = renderToStaticMarkup(createElement(MathText, {
        markdown: true, value: 'The letters !, #, \\\\$, % and &. Which number does \\\\$ stand for?',
      }));
      assert.ok(!dollars.includes('katex'));
      assert.equal(dollars.replace(/<[^>]+>/g, '').trim(), 'The letters !, #, $, % and &amp;. Which number does $ stand for?');
      const nested = renderToStaticMarkup(createElement(MathText, {
        markdown: true, value: '- Parent\\n\\n  - Nested **value** $x+1$\\n\\n  End.',
      }));
      assert.equal((nested.match(/<li>/g) ?? []).length, 2);
      assert.ok(nested.includes('katex'));
      assert.ok(nested.includes('End.'));
      for (const list of ['- Look:\\n  - One\\n  - Two\\n- Next', '1. Look:\\n\\n   1. One\\n\\n   2. Two\\n\\n2. Next']) {
        const spaced = renderToStaticMarkup(createElement(MathText, { markdown: true, value: list }));
        assert.equal((spaced.match(/<li>/g) ?? []).length, 4);
        assert.doesNotMatch(spaced, /getgo-text-preserve-lines">\\s*<\\/span>/, 'no blank line around nested items');
      }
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
      for (const border of ['none', 'solid', 'dashed', 'dotted', 'double']) {
        const styledTable = renderToStaticMarkup(createElement(MathText, {
          markdown: true,
          value: '<!-- table-border: ' + border + ' -->\\n\\n'
            + '| Match | Result |\\n| --- | --- |\\n| **Russia** | $5-0$ |',
        }));
        assert.ok(styledTable.includes('<table data-table-border="' + border + '">'));
        assert.ok(styledTable.includes('<th scope="col">'));
        assert.ok(styledTable.includes('<strong>'));
        assert.ok(styledTable.includes('katex'));
        assert.ok(!styledTable.includes('table-border:'));
      }
      const { question: preview } = questionService.loadStatic({
        question_no: 22,
        text_en: 'Results:\\n\\n<!-- table-border: none -->\\n\\n'
          + '| --- | --- |\\n| Russia VS Saudi Arabia | Russia won 5 – 0 |\\n\\n'
          + 'What is the total?',
      });
      const matchesOnly = renderToStaticMarkup(createElement(MathText, { markdown: true, value: preview.text_en }));
      assert.ok(matchesOnly.includes('<table data-table-border="none">'));
      assert.ok(!matchesOnly.includes('<thead>'));
      assert.equal((matchesOnly.match(/<tr>/g) ?? []).length, 1);
      assert.ok(matchesOnly.indexOf('What is the total?') > matchesOnly.indexOf('</table>'));
      const spans = renderToStaticMarkup(createElement(MathText, { markdown: true, value:
        '| --- | --- |\\n| <!-- colspan: 2 --> Merge | |\\n| <!-- colspan: 2 --> Keep | Existing content |',
      }));
      assert.equal((spans.match(/colSpan="2"/gi) ?? []).length, 1);
      assert.equal((spans.match(/<td[ >]/g) ?? []).length, 3);
      assert.ok(spans.includes('class="getgo-text-preserve-lines">Merge</span>'));
      assert.ok(!spans.includes('class="getgo-text-preserve-lines"> Merge</span>'));
      assert.ok(spans.includes('Existing content'));
      assert.ok(!spans.includes('colspan:'));
      const verticalSpan = renderToStaticMarkup(createElement(MathText, { markdown: true, value:
        '| --- | --- |\\n| <!-- rowspan: 2 --> Merge | A |\\n|  | B |',
      }));
      assert.equal((verticalSpan.match(/rowSpan="2"/gi) ?? []).length, 1);
      assert.equal((verticalSpan.match(/<td[ >]/g) ?? []).length, 3);
    } finally { await server.close(); }
  `], { cwd: process.cwd(), encoding: "utf8", timeout: 15_000, maxBuffer: 1_000_000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
