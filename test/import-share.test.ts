import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import yazl from "yazl";
import { openLibrary, type Library } from "@/lib/library";
import { importShare, type ShareFile } from "@/lib/import-share";
import type { GameMap } from "@/lib/game-map";

let root: string, dir: string, lib: Library, contents: Record<string, Buffer>, downloads: string[];
beforeAll(async () => { root = await mkdtemp(path.join(os.tmpdir(), "import-")); });
afterAll(() => rm(root, { recursive: true, force: true }));
beforeEach(async () => { dir = await mkdtemp(path.join(root, "x-")); lib = await openLibrary(dir); contents = {}; downloads = []; });

const png = (color: string) => sharp({ create: { width: 8, height: 8, channels: 4, background: color } }).png().toBuffer();
const zip = async (files: Record<string, Buffer>) => {
  const z = new yazl.ZipFile();
  for (const [n, b] of Object.entries(files)) z.addBuffer(b, n);
  z.end();
  const c: Buffer[] = []; for await (const x of z.outputStream) c.push(x as Buffer);
  return Buffer.concat(c);
};
const map: GameMap = {
  usageRights: "Ask first.",
  games: [{ provider: "Acme", title: "Lucky Fox", from: ["Fox", "Week 1.zip/Fox"] }, { provider: "Acme", title: "Moon", from: ["Week 1.zip/Moon"] }],
  leaveOut: [{ name: "Secret", why: "exclusive", from: ["Secret", "Week 1.zip/Secret"] }],
};
const run = (extra: Partial<Parameters<typeof importShare>[0]> = {}) => {
  const files: ShareFile[] = Object.entries(contents).map(([p, b]) => ({ id: p, path: p, bytes: b.length }));
  return importShare({ files, map, library: lib, dataDir: dir, log: () => {}, download: async (f, to) => { downloads.push(f.path); await writeFile(to, contents[f.path]); }, ...extra });
};
const paths = async (slug: string) => (await lib.getGame(slug))?.assets.map((a) => a.path);

it("sorts files into kits, opens zips and never downloads what is left out", async () => {
  contents = {
    "Fox/Logos/logo.png": await png("red"),
    "Secret/logo.png": await png("blue"),
    "Week 1.zip": await zip({ "Fox/Symbols/wild.png": await png("green"), "Moon/Logo/logo.png": await png("white"), "Secret/Logo/logo.png": await png("blue"), "Stray/x.png": await png("pink") }),
  };
  const r = await run();
  expect(downloads.sort()).toEqual(["Fox/Logos/logo.png", "Week 1.zip"]);
  expect(await paths("acme--lucky-fox")).toEqual(["logo/Logos/logo.png", "symbols/Symbols/wild.png"]);
  expect(await paths("acme--moon")).toEqual(["logo/Logo/logo.png"]);
  expect((await lib.listGames()).map((g) => g.title).sort()).toEqual(["Lucky Fox", "Moon"]);
  expect((await lib.getGame("acme--moon"))!.usageRights).toBe("Ask first.");
  expect(r.unassigned).toEqual(["Week 1.zip/Stray/x.png"]);
  expect(r.failed).toEqual([]);
});
it("keeps two different files of one name and drops an exact copy", async () => {
  contents = { "Fox/Logo/logo.png": await png("red"), "Fox/a.zip": await zip({ "Logo/logo.png": await png("red") }), "Fox/b.zip": await zip({ "Logo/logo.png": await png("blue") }), "Week 1.zip": await zip({ "Fox/Logo/logo.png": await png("green") }) };
  await run();
  const got = (await lib.getGame("acme--lucky-fox"))!.assets.map((a) => a.path);
  expect(got).toHaveLength(3);
  expect(new Set(got).size).toBe(3);
});
it("picks up where it stopped, without repeating finished files", async () => {
  contents = { "Fox/Logo/logo.png": await png("red"), "Fox/Logo/bad.png": await png("blue") };
  const first = await run({ attempts: 1, download: async (f, to) => { if (f.path.includes("bad")) throw new Error("no network"); await writeFile(to, contents[f.path]); } });
  expect(first.failed).toEqual([{ path: "Fox/Logo/bad.png", why: "no network" }]);
  const second = await run();
  expect(downloads).toEqual(["Fox/Logo/bad.png"]);
  expect(second.failed).toEqual([]);
  expect(await paths("acme--lucky-fox")).toEqual(["logo/Logo/bad.png", "logo/Logo/logo.png"]);
});
it("rejects a download of the wrong size", async () => {
  contents = { "Fox/Logo/logo.png": await png("red") };
  const r = await run({ attempts: 1, download: async (_f, to) => { await writeFile(to, "short"); } });
  expect(r.failed[0].why).toMatch(/size/);
});
it("can load only the named games", async () => {
  contents = { "Fox/Logo/logo.png": await png("red"), "Week 1.zip": await zip({ "Fox/Symbols/w.png": await png("blue"), "Moon/Logo/logo.png": await png("white") }) };
  await run({ only: ["Moon"] });
  expect(downloads).toEqual(["Week 1.zip"]);
  expect((await lib.listGames()).map((g) => g.title)).toEqual(["Moon"]);
  // A partial run must not mark the shared zip as finished for the other games.
  await run();
  expect(await paths("acme--lucky-fox")).toEqual(["logo/Logo/logo.png", "symbols/Symbols/w.png"]);
});
