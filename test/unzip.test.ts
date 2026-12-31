import { afterAll, beforeAll, expect, it } from "vitest";
import { mkdtemp, readFile, rm, truncate, writeFile, stat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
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
