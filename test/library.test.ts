import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, rm, readdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { Readable } from "node:stream";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import yauzl from "yauzl";
import { openLibrary, type Library } from "@/lib/library";

let dir: string, lib: Library;
beforeAll(async () => { dir = await mkdtemp(path.join(os.tmpdir(), "kits-")); lib = await openLibrary(path.join(dir, "data")); });
afterAll(async () => { await lib.close(); await rm(dir, { recursive: true, force: true }); });

const png = (w = 100, h = 80, alpha = 0) =>
  sharp({ create: { width: w, height: h, channels: 4, background: { r: 200, g: 10, b: 10, alpha } } }).png().toBuffer();
const stream = (b: Buffer) => Readable.from([b]);
const newGame = (title: string, extra = {}) => lib.saveGame({ provider: "Playtech", title, ...extra });

async function unzip(buf: Buffer) {
  const out: Record<string, Buffer> = {};
  await new Promise<void>((ok, no) => yauzl.fromBuffer(buf, { lazyEntries: true }, (e, z) => {
    if (e) return no(e);
    z.on("entry", (en) => z.openReadStream(en, async (er, s) => {
      if (er) return no(er);
      const c: Buffer[] = []; for await (const x of s) c.push(x as Buffer);
      out[en.fileName] = Buffer.concat(c); z.readEntry();
    })).on("end", ok).on("error", no).readEntry();
  }));
  return out;
}
const collect = async (s: Readable) => { const c: Buffer[] = []; for await (const x of s) c.push(x as Buffer); return Buffer.concat(c); };

describe("library", () => {
  it("treats differently typed names as the same game and keeps rights notes", async () => {
    const a = await newGame("Age of the Gods", { usageRights: "US only" });
    const b = await lib.saveGame({ provider: "PLAYTECH", title: "age of the gods" });
    expect(b.id).toBe(a.id);
    expect((await lib.getGame(a.slug))!.usageRights).toBe("US only");
    expect(await lib.listProviders()).toHaveLength(1);
  });
  it("requires a provider and a title", async () => {
    await expect(lib.saveGame({ provider: " ", title: "x" })).rejects.toThrow(/provider/i);
    await expect(lib.saveGame({ provider: "x", title: "™" })).rejects.toThrow(/title/i);
  });
  it("reads image size and real transparency", async () => {
    const g = await newGame("Images");
    await lib.saveAsset(g.id, "logo/clear.png", stream(await png()));
    await lib.saveAsset(g.id, "logo/solid.png", stream(await png(50, 50, 1)));
    const { assets } = (await lib.getGame(g.slug))!;
    expect(assets.map((a) => [a.path, a.width, a.height, a.transparent, a.kind])).toEqual([
      ["logo/clear.png", 100, 80, true, "image"], ["logo/solid.png", 50, 50, false, "image"]]);
  });
  it("keeps an unreadable image but flags it", async () => {
    const g = await newGame("Broken");
    await lib.saveAsset(g.id, "logo/bad.png", stream(Buffer.from("not a png")));
    const [a] = (await lib.getGame(g.slug))!.assets;
    expect(a).toMatchObject({ kind: "other", problem: "This image could not be read." });
  });
  it("reads recording length", async () => {
    const f = path.join(dir, "r.mp4");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=red:s=64x64:r=10:d=11", "-pix_fmt", "yuv420p", f]);
    const g = await newGame("Video");
    await lib.saveAsset(g.id, "recordings/r.mp4", stream(readFileSync(f)));
    const [a] = (await lib.getGame(g.slug))!.assets;
    expect(a.kind).toBe("video");
    expect(a.duration).toBeCloseTo(11, 0);
  });
  it("replaces a file at the same path and cleans up the old one", async () => {
    const g = await newGame("Replace");
    await lib.saveAsset(g.id, "logo/a.png", stream(await png(10, 10)));
    const before = await readdir(path.join(dir, "data/files", g.id));
    await lib.saveAsset(g.id, "logo/a.png", stream(await png(20, 20)));
    const { assets } = (await lib.getGame(g.slug))!;
    expect(assets.map((a) => a.width)).toEqual([20]);
    expect(await readdir(path.join(dir, "data/files", g.id))).toHaveLength(before.length);
  });
  it("keeps shared bytes when one of two identical files is deleted", async () => {
    const g = await newGame("Twins"); const b = await png();
    const a1 = await lib.saveAsset(g.id, "logo/a.png", stream(b));
    const a2 = await lib.saveAsset(g.id, "logo/b.png", stream(b));
    await lib.deleteAsset(a1.id);
    expect(await collect((await lib.readAsset(a2.id))!.open())).toEqual(b);
  });
  it("refuses unsafe paths", async () => {
    const g = await newGame("Unsafe");
    await expect(lib.saveAsset(g.id, "logo/../../x.png", stream(await png()))).rejects.toThrow(/folder/i);
  });
  it("tags backgrounds by file name, and lets a person change it", async () => {
    const g = await newGame("Backgrounds");
    await lib.saveAsset(g.id, "key-art/Main_BG.png", stream(await png()));
    const h = await lib.saveAsset(g.id, "key-art/bgirl.png", stream(await png()));
    const tags = async () => (await lib.getGame(g.slug))!.assets.map((a) => a.isBackground);
    expect(await tags()).toEqual([true, false]);
    await lib.setBackground(h.id, true);
    expect(await tags()).toEqual([true, true]);
  });
  it("downloads a zip in the upload format, with kit.json", async () => {
    const g = await newGame("Zip Me", { usageRights: "Ask first", extra: { rtp: 96 } }); const b = await png();
    await lib.saveAsset(g.id, "symbols/en/wild.png", stream(b));
    const files = await unzip(await collect(await lib.zipKit(g.slug) as Readable));
    expect(Object.keys(files).sort()).toEqual(["playtech/zip-me/kit.json", "playtech/zip-me/symbols/en/wild.png"]);
    expect(files["playtech/zip-me/symbols/en/wild.png"]).toEqual(b);
    expect(JSON.parse(files["playtech/zip-me/kit.json"].toString())).toEqual({ rtp: 96, title: "Zip Me", provider: "Playtech", usageRights: "Ask first" });
  });
  it("never mixes placeholder and real files in one kit", async () => {
    await newGame("Fake", { placeholder: true });
    await expect(newGame("Fake")).rejects.toThrow(/placeholder/i);
  });
  it("searches titles and providers, and filters by provider", async () => {
    await lib.saveGame({ provider: "Aristocrat", title: "100% Buffalo" });
    const titles = async (q: object) => (await lib.listGames(q)).map((g) => g.title);
    expect(await titles({ search: "buff" })).toEqual(["100% Buffalo"]);
    expect(await titles({ search: "aristo" })).toEqual(["100% Buffalo"]);
    expect(await titles({ search: "0% B" })).toEqual(["100% Buffalo"]);
    expect(await titles({ search: "%" })).toEqual(["100% Buffalo"]);
    expect(await titles({ provider: "aristocrat" })).toEqual(["100% Buffalo"]);
  });
  it("deletes a game with its files", async () => {
    const g = await newGame("Gone");
    await lib.saveAsset(g.id, "logo/a.png", stream(await png()));
    await lib.deleteGame(g.id);
    expect(await lib.getGame(g.slug)).toBeNull();
    expect(await readdir(path.join(dir, "data/files"))).not.toContain(g.id);
  });
  it("keeps everything after a restart", async () => {
    await lib.close(); lib = await openLibrary(path.join(dir, "data"));
    expect((await lib.listGames({ search: "zip me" }))).toHaveLength(1);
  });
  it("takes a background from its folder name too", async () => {
    const g = await newGame("Folder Background");
    expect((await lib.saveAsset(g.id, "key-art/Backgrounds/base game.png", stream(await png()))).isBackground).toBe(true);
    expect((await lib.saveAsset(g.id, "key-art/BKG2.png", stream(await png()))).isBackground).toBe(true);
    expect((await lib.saveAsset(g.id, "key-art/Characters/wolf.png", stream(await png()))).isBackground).toBe(false);
  });
  it("keeps other files on the game page but out of the catalog's lists", async () => {
    const g = await newGame("Many Files");
    await lib.saveAsset(g.id, "other/Tiles/300 x 300.png", stream(await png()));
    await lib.saveAsset(g.id, "logo/logo.png", stream(await png()));
    expect((await lib.listGames({ search: "Many Files" }))[0].assets.map((a) => a.path)).toEqual(["logo/logo.png"]);
    expect((await lib.getGame(g.slug))!.assets.map((a) => a.path)).toEqual(["logo/logo.png", "other/Tiles/300 x 300.png"]);
  });
});

it("refuses to open a library that another running program has open", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "lock-"));
  await writeFile(path.join(dir, "in-use"), String(process.ppid));
  await expect(openLibrary(dir)).rejects.toThrow(/already open/);
  await writeFile(path.join(dir, "in-use"), "999999999");
  const l = await openLibrary(dir);
  await l.close();
  await rm(dir, { recursive: true, force: true });
});
