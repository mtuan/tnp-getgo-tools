import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { PNG } from "pngjs";
import { readableQuestionImages, type ImageDecoder } from "../src/features/ai/main/answer-check-images.js";

type Pixels = { width: number; height: number; data: Buffer };

/** Electron's image API on pngjs: premultiplied BGRA bitmaps, nearest-pixel resizing. */
function image({ width, height, data }: Pixels) {
  return {
    isEmpty: () => !width, getSize: () => ({ width, height }), toBitmap: () => data,
    resize: (size: { width: number; height: number }) => {
      const next = Buffer.alloc(size.width * size.height * 4);
      for (let y = 0; y < size.height; y += 1) for (let x = 0; x < size.width; x += 1) {
        const from = (Math.floor(y * height / size.height) * width + Math.floor(x * width / size.width)) * 4;
        data.copy(next, (y * size.width + x) * 4, from, from + 4);
      }
      return image({ ...size, data: next });
    },
    toPNG: () => { const png = new PNG({ width, height }); swap(data).copy(png.data); return PNG.sync.write(png); },
    toJPEG: () => Buffer.from(`jpeg ${width}x${height}`),
  };
}
const swap = (data: Buffer) => Buffer.from(data.map((_, index) => data[index % 4 === 0 ? index + 2 : index % 4 === 2 ? index - 2 : index]));
const decoder = {
  createFromBuffer: (bytes: Buffer) => {
    const { width, height, data } = PNG.sync.read(bytes);
    return image({ width, height, data: Buffer.from(swap(data).map((value, index, all) => index % 4 === 3 ? value : Math.round(value * all[index - index % 4 + 3] / 255))) });
  },
  createFromBitmap: (data: Buffer, size: { width: number; height: number }) => image({ ...size, data }),
} as unknown as ImageDecoder;

function png(width: number, height: number, color: number[]) {
  const file = new PNG({ width, height });
  for (let index = 0; index < file.data.length; index += 1) file.data[index] = color[index % 4];
  return PNG.sync.write(file);
}

async function setup(t: TestContext, files: Record<string, Buffer>) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "answer-check-images-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const [source, copies] = [path.join(root, "source"), path.join(root, "copies")];
  await Promise.all([source, copies].map(folder => fs.mkdir(folder)));
  const paths = Object.keys(files).map(name => path.join(source, name));
  await Promise.all(paths.map(file => fs.writeFile(file, files[path.basename(file)])));
  return { paths, copies, unchanged: async () => {
    for (const file of paths) assert.deepEqual(await fs.readFile(file), files[path.basename(file)]);
    assert.deepEqual((await fs.readdir(source)).sort(), Object.keys(files).sort());
  } };
}
const read = async (file: string) => PNG.sync.read(await fs.readFile(file));

test("small pictures are enlarged with their order, names and shape kept, and the originals stay", async t => {
  const { paths, copies, unchanged } = await setup(t, { "choice-b.png": png(160, 80, [10, 20, 30, 255]), "choice-a.png": png(20, 40, [0, 0, 0, 255]),
    "photo.JPG": png(400, 200, [0, 0, 0, 255]) });
  const sent = await readableQuestionImages(paths, copies, decoder);
  assert.deepEqual(sent.map(file => path.basename(file)), ["choice-b.png", "choice-a.png", "photo.JPG"]);
  assert.ok(sent.every(file => file.startsWith(copies)));
  const [first, tiny] = [await read(sent[0]), await read(sent[1])];
  assert.deepEqual([first.width, first.height, ...first.data.subarray(0, 4)], [800, 400, 10, 20, 30, 255]);
  assert.deepEqual([tiny.width, tiny.height], [120, 240], "never more than six times");
  assert.equal(await fs.readFile(sent[2], "utf8"), "jpeg 800x400");
  await unchanged();
});

test("large pictures and other formats are sent as they are", async t => {
  const { paths, copies, unchanged } = await setup(t, { "large.png": png(800, 10, [0, 0, 0, 255]), "drawing.svg": Buffer.from("<svg/>") });
  assert.deepEqual(await readableQuestionImages(paths, copies, decoder), paths);
  assert.deepEqual(await fs.readdir(copies), []);
  await unchanged();
});

test("transparent pictures are put on white", async t => {
  const { paths, copies } = await setup(t, { "clear.png": png(200, 200, [0, 0, 0, 0]), "half.png": png(200, 200, [255, 0, 0, 128]) });
  const [clear, half] = await Promise.all((await readableQuestionImages(paths, copies, decoder)).map(read));
  assert.deepEqual([...clear.data.subarray(0, 4)], [255, 255, 255, 255]);
  assert.deepEqual([...half.data.subarray(0, 4)], [255, 127, 127, 255]);
});

test("a picture that can't be resized is sent as it is, without stopping the others", async t => {
  t.mock.method(console, "warn", () => undefined);
  const { paths, copies, unchanged } = await setup(t, { "broken.png": Buffer.from("not a picture"), "good.png": png(100, 100, [0, 0, 0, 255]) });
  const sent = await readableQuestionImages(paths, copies, decoder);
  assert.equal(sent[0], paths[0]);
  assert.equal((await read(sent[1])).width, 600);
  await unchanged();
});
