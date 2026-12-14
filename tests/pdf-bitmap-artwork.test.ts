import assert from "node:assert/strict";
import test from "node:test";
import { recoverPdfBitmapArtwork } from "../src/features/ai/main/pdf-bitmap-artwork.js";

const text = (id: string, value: string, bbox: number[]) => ({ id, type: "text", text: value, bbox });
const tile = (id: string, bbox: number[]) => ({ id, type: "image", asset: `assets/${id}.png`, bbox });

test("recovers tiled body art and fills the original option slots from PDF labels", () => {
  const row = {
    text: "Which one?", textVi: "", choices: ["", "", "Neither"], figures: [] as string[][],
    elementIds: ["header", "label-a", "label-b", "closing-b", "label-c", "body-right"],
  };
  const page = { elements: [
    text("header", "1. Which one?", [0, 0, 90, 10]),
    text("label-a", "(A)", [0, 30, 10, 40]),
    text("label-b", "(B", [54, 42, 61, 52]),
    text("closing-b", ")", [61, 42, 64, 52]),
    text("label-c", "(C) Neither", [0, 53, 40, 62]),
    tile("a-left", [10, 15, 19, 35]),
    tile("a-right", [18.1, 15, 30, 35]),
    tile("b-left", [45, 15, 60, 40]),
    tile("b-right", [60, 15, 75, 40]),
    tile("body-left", [110, 11, 125, 47]),
    tile("body-right", [125, 11, 140, 47]),
    tile("next-question", [0, 70, 20, 90]),
  ] };
  assert.deepEqual(recoverPdfBitmapArtwork([row], [page]), { merged: 3, choices: 2 });
  assert.deepEqual(row.choices, ["image:a-left", "image:b-left", "Neither"]);
  assert.deepEqual(row.figures, [["a-left", "a-right"], ["b-left", "b-right"], ["body-right", "body-left"]]);
  assert.ok(!row.elementIds.includes("next-question"));
});

test("restores a missing choice from a pre-rendered figure without merging it into a neighboring image", () => {
  const label = { id: "label", type: "text", text: "(A)", bbox: [10, 50, 20, 60] };
  const stem = { id: "stem", type: "text", text: "Which figure?", bbox: [5, 10, 40, 20] };
  const figure = { id: "figure", type: "image", asset: "figure.png", bbox: [20, 30, 40, 57], derivedFrom: ["drawing"] };
  const neighbor = { id: "neighbor", type: "image", asset: "neighbor.png", bbox: [40, 30, 60, 57] };
  const row = { text: stem.text, textVi: "", elementIds: [stem.id, label.id], choices: [""], figures: [] as string[][] };
  assert.deepEqual(recoverPdfBitmapArtwork([row], [{ elements: [stem, label, figure, neighbor] }]), { merged: 0, choices: 1 });
  assert.deepEqual(row.choices, ["image:figure"]);
  assert.deepEqual(row.elementIds, ["stem", "label", "figure"]);
  assert.deepEqual(row.figures, []);
});
