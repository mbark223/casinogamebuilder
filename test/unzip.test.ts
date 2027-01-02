import { afterAll, beforeAll, expect, it } from "vitest";
import { mkdtemp, readFile, rm, truncate, writeFile, stat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import yazl from "yazl";
import { eachFile } from "@/lib/unzip";

let dir: string;
beforeAll(async () => { dir = await mkdtemp(path.join(os.tmpdir(), "unzip-")); });
afterAll(() => rm(dir, { recursive: true, force: true }));

const zip = async (files: Record<string, Buffer>) => {
  const z = new yazl.ZipFile();
  for (const [name, b] of Object.entries(files)) z.addBuffer(b, name);
  z.end();
  const c: Buffer[] = []; for await (const x of z.outputStream) c.push(x as Buffer);
  return Buffer.concat(c);
};
const read = async (file: string, name: string) => {
  const out: Record<string, number> = {};
  const lost: string[] = [];
  await eachFile(file, name, dir, async (p, f) => { out[p] = (await readFile(f)).length; }, (p) => lost.push(p));
  return { out, lost };
};

it("opens zips inside zips and passes plain files through", async () => {
  const f = path.join(dir, "a.zip");
  await writeFile(f, await zip({ "Logo/x.png": randomBytes(50), "In.zip": await zip({ "Symbols/w.png": randomBytes(70) }), "empty.txt": Buffer.alloc(0) }));
  expect(await read(f, "Fox/a.zip")).toEqual({ out: { "Fox/a.zip/Logo/x.png": 50, "Fox/a.zip/In.zip/Symbols/w.png": 70, "Fox/a.zip/empty.txt": 0 }, lost: [] });
  expect((await stat(f)).size).toBeGreaterThan(0);
  expect((await read(f, "a.png")).out["a.png"]).toBeGreaterThan(0);
});

it("saves the whole files from a zip whose end is missing", async () => {
  const f = path.join(dir, "cut.zip");
  const files = { "one.png": randomBytes(5000), "two.png": randomBytes(5000), "three.png": randomBytes(5000) };
  await writeFile(f, await zip(files));
  await truncate(f, 12000);
  expect(await read(f, "cut.zip")).toEqual({ out: { "cut.zip/one.png": 5000, "cut.zip/two.png": 5000 }, lost: ["cut.zip/three.png"] });
});

it("reports a zip that holds nothing readable", async () => {
  const f = path.join(dir, "bad.zip");
  await writeFile(f, randomBytes(400));
  expect(await read(f, "bad.zip")).toEqual({ out: {}, lost: ["bad.zip"] });
});

it("reads names with special letters, also from zips that don't say how names are written", async () => {
  const f = path.join(dir, "tm.zip"), whole = await zip({ "Buffalo™/Café.png": randomBytes(9), "plain.png": randomBytes(9) });
  // Mac and some design tools write UTF-8 names without setting the flag that says so.
  for (const [mark, flagAt] of [[0x04034b50, 6], [0x02014b50, 8]]) {
    for (let i = 0; i < whole.length - 4; i++) if (whole.readUInt32LE(i) === mark) whole.writeUInt16LE(whole.readUInt16LE(i + flagAt) & ~0x800, i + flagAt);
  }
  await writeFile(f, whole);
  expect(Object.keys((await read(f, "tm.zip")).out)).toEqual(["tm.zip/Buffalo™/Café.png", "tm.zip/plain.png"]);
});

const streamed = async (files: Record<string, Buffer>, compress = true) => {
  const z = new yazl.ZipFile();
  for (const [name, b] of Object.entries(files)) z.addReadStream(Readable.from([b]), name, { compress });
  z.end();
  const c: Buffer[] = []; for await (const x of z.outputStream) c.push(x as Buffer);
  return Buffer.concat(c);
};
it("saves the whole files from a cut zip that was written without sizes", async () => {
  const f = path.join(dir, "stream.zip"), files = { "a/one.png": randomBytes(90_000), "empty.txt": Buffer.alloc(0), "two.txt": Buffer.from("text ".repeat(9000)), "three.png": randomBytes(90_000), "four.png": randomBytes(9) };
  await writeFile(f, (await streamed(files)).subarray(0, 150_000));
  expect(await read(f, "s.zip")).toEqual({ out: { "s.zip/a/one.png": 90_000, "s.zip/empty.txt": 0, "s.zip/two.txt": 45_000 }, lost: ["s.zip/three.png"] });
});
it("does so for a zip inside a cut zip too", async () => {
  const f = path.join(dir, "outer.zip"), inner = await streamed({ "one.png": randomBytes(50_000), "two.png": randomBytes(50_000) });
  await writeFile(f, (await zip({ "In.zip": inner })).subarray(0, 70_000));
  expect(await read(f, "o.zip")).toEqual({ out: { "o.zip/In.zip/one.png": 50_000 }, lost: ["o.zip/In.zip/two.png"] });
  await writeFile(f, (await streamed({ "In.zip": inner })).subarray(0, 70_000));
  expect(await read(f, "o.zip")).toEqual({ out: { "o.zip/In.zip/one.png": 50_000 }, lost: ["o.zip/In.zip/two.png"] });
});
it("says so when it has to stop in a cut zip", async () => {
  const f = path.join(dir, "stored.zip");
  await writeFile(f, (await streamed({ "one.png": randomBytes(5000), "two.png": randomBytes(5000) }, false)).subarray(0, 8000));
  expect(await read(f, "x.zip")).toEqual({ out: {}, lost: ["x.zip/one.png"] });
});
