import assert from "node:assert/strict";
import test from "node:test";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models";
import { withTrailingEmptyInlineChoice } from "../src/features/quiz-editor/domain/inline-choice-editor";
import { editInlineQuestionText } from "../src/features/quiz-editor/domain/inline-question-text";
import {
  appendTableColumn, appendTableRow, coveredTableCells, deleteTableAxis, markdownTableRanges, mergeTableCells, mergeTableColumns,
  parseEditableMarkdownTable, serializeEditableMarkdownTable, splitTableCell, writeTableCells,
} from "../src/shared/ui/markdown-table-editor-model";

const record = (choices: Record<string, unknown>): ContestQuizQuestionRecord => ({
  question_no: 17,
  text_en: "Choose one.",
  answer: { type: "choice", correct: "A", choices },
});

test("inline choice editing always exposes one empty option at the end", () => {
  const original = record({ A: "First", B: "Second" });
  const prepared = withTrailingEmptyInlineChoice(original);

  assert.deepEqual(prepared.answer?.choices, { A: "First", B: "Second", C: "" });
  assert.deepEqual(original.answer?.choices, { A: "First", B: "Second" });
  assert.equal(withTrailingEmptyInlineChoice(prepared), prepared);
});

test("inline choice editing appends after the highest existing alphabetic label", () => {
  const prepared = withTrailingEmptyInlineChoice(record({ A: "First", C: "Third" }));
  assert.deepEqual(prepared.answer?.choices, { A: "First", C: "Third", D: "" });
});

test("inline editing does not turn input answers into choices", () => {
  const input: ContestQuizQuestionRecord = {
    question_no: 17,
    text_en: "Enter a number.",
    answer: { type: "input", correct: 12 },
  };
  assert.equal(withTrailingEmptyInlineChoice(input), input);
});

test("removing the last inline reference keeps the image in the question gallery", () => {
  const image = "asset:figure.png?size=custom&width=120&height=42";
  const question = {
    ...record({ A: "First" }),
    text_en: ["See the figure.", `![Figure](${image})`],
    text_vn: "Xem ![hình](asset:shared.png) và hình bên dưới.",
    image_datas: ["asset:existing.png"],
  };
  const edited = editInlineQuestionText(question, "en", "See the figure.");
  assert.equal(edited.text_en, "See the figure.");
  assert.deepEqual(edited.image_datas, ["asset:existing.png", image]);
  assert.deepEqual(question.image_datas, ["asset:existing.png"]);
});

test("inline editing only keeps one copy and waits until neither locale uses the image", () => {
  const question = {
    ...record({ A: "First" }),
    text_en: "![Shared](asset:shared.png) ![Gallery](asset:gallery.png) ![Again](asset:gallery.png?width=50)",
    text_vn: "![Hình](asset:shared.png?width=100)",
    image_datas: ["asset:gallery.png?width=50"],
  };
  const edited = editInlineQuestionText(question, "en", "See the figures.");
  assert.deepEqual(edited.image_datas, question.image_datas);
  const bothEdited = editInlineQuestionText(edited, "vi", "Xem hình.");
  assert.deepEqual(bothEdited.image_datas, [...question.image_datas, "asset:shared.png?width=100"]);
  const removedThroughGallery = { ...bothEdited, image_datas: [] };
  assert.deepEqual(editInlineQuestionText(removedThroughGallery, "en", "Updated text.").image_datas, []);
});

test("inline table editing locates Markdown tables without capturing surrounding text or fenced samples", () => {
  const markdown = "<!-- table-border: none -->\n\n| --- | --- |\n| Turn 1 | ![Figure](asset:turn.png) |\n| Turn 2 |  |";
  const prompt = `Example:\n${markdown}\n\nWhat happens next?\n\n\`\`\`md\n${markdown}\n\`\`\``;
  assert.deepEqual(markdownTableRanges(prompt).map(({ start, end }) => prompt.slice(start, end)), [markdown]);
  assert.equal(serializeEditableMarkdownTable(parseEditableMarkdownTable(markdown)), markdown);
});

test("table cells merge across rows and columns, split, and retain content when the grid grows", () => {
  const original = parseEditableMarkdownTable("| --- | --- |\n| A | B |\n| C | D |");
  const merged = mergeTableCells(original, [
    { row: 0, column: 0 }, { row: 0, column: 1 }, { row: 1, column: 0 }, { row: 1, column: 1 },
  ])!;
  assert.deepEqual(merged.rows[0][0], { text: "A\nB\nC\nD", rowSpan: 2, colSpan: 2 });
  assert.deepEqual([...coveredTableCells(merged)], ["0:1", "1:0", "1:1"]);
  const reloaded = parseEditableMarkdownTable(serializeEditableMarkdownTable(merged));
  assert.deepEqual(reloaded, merged);
  const expanded = appendTableColumn(appendTableRow(splitTableCell(reloaded, { row: 0, column: 0 })));
  assert.equal(expanded.rows.length, 3);
  assert.equal(expanded.separators.length, 3);
  assert.equal(expanded.rows[0][0].text, "A\nB\nC\nD");
  assert.equal(coveredTableCells(expanded).size, 0);
});

test("pasting into the expansion edge grows the table only as far as the pasted cells", () => {
  const initial = parseEditableMarkdownTable("| --- | --- |\n| A | B |");
  const expanded = writeTableCells(initial, { row: 1, column: 2 }, [["C", "D"], ["E", "F"]]);
  assert.deepEqual(expanded.rows.map(row => row.map(cell => cell.text)), [
    ["A", "B", "", ""], ["", "", "C", "D"], ["", "", "E", "F"],
  ]);
  assert.equal(expanded.separators.length, 4);
});

test("deleting through a merged cell keeps its text in the remaining part of the merge", () => {
  const initial = parseEditableMarkdownTable("| --- | --- |\n| <!-- rowspan: 2 --> Shared | A |\n|  | B |\n| End | C |");
  const after = deleteTableAxis(initial, "row", [0]);
  assert.deepEqual(after.rows.map(row => row.map(cell => cell.text)), [["Shared", "B"], ["End", "C"]]);
  assert.equal(after.rows[0][0].rowSpan, 1);
  assert.equal(deleteTableAxis(after, "column", [0, 1]), after);
});

test("merging columns keeps each row and the header, and combines their text independently", () => {
  const initial = parseEditableMarkdownTable("| Label | Detail | Image |\n| --- | --- | --- |\n| Turn 1 | Two marbles | ![Figure](asset:one.png) |\n| Turn 2 | Three marbles | ![Figure](asset:two.png) |");
  const merged = mergeTableColumns(initial, [0, 1])!;
  assert.equal(merged.header, true);
  assert.equal(merged.separators.length, 2);
  assert.deepEqual(merged.rows.map(row => row.map(cell => cell.text)), [
    ["Label\nDetail", "Image"],
    ["Turn 1\nTwo marbles", "![Figure](asset:one.png)"],
    ["Turn 2\nThree marbles", "![Figure](asset:two.png)"],
  ]);
});
