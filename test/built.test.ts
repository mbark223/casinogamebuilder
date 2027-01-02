import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import installed from "@ffmpeg-installer/ffmpeg";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { breakLines, SIZES, type SizeId } from "@/lib/ad-rules";
import { allDrawn, artFor, buildAds, builtFile, listBuilt, liveGames, parseInput, setApproved, setLive } from "@/lib/built";
import { deleteClip, saveClip } from "@/lib/creators";
import { openLibrary, type Library } from "@/lib/library";

let dir: string, data: string, lib: Library, game: string;
const terms = "New casino players only. Must be 21+ and physically present in MI or NJ. Must wager at least $5 cash. 100 Bonus Spins per day after qualifying wagering. Must claim each day's spins. Full terms at example.com. Void where prohibited. Gambling problem? Call 1-800-GAMBLER.";
const pic = (w: number, h: number, alpha = 1) => sharp({ create: { width: w, height: h, channels: 4, background: { r: 30, g: 90, b: 160, alpha } } }).png().toBuffer();
/** A shape in the middle of a see-through picture, like a real logo. */
const cut = async (w: number, h: number) => sharp(await pic(w, h, 0)).composite([{ input: await pic(w - 40, h - 40) }]).png().toBuffer();
const brandJson = { slug: "acme", name: "Acme Casino", colors: [{ name: "Crimson (disclaimer band)", hex: "#A71E40" }], logos: [{ file: "logo.png", on: "dark" }], markets: [
  { id: "us", name: "United States", places: "Michigan, New Jersey", offer: "required", offers: [{ headline: "500 Bonus Spins", terms }], callout: "Physically present in MI and NJ only. Gambling Problem? Call 1-800-GAMBLER" },
  { id: "on", name: "Ontario", offer: "never", headlines: ["Play Your Favourites"], disclaimer: "Must be 21 or older. For help, call 1-866-531-2600.", badge: "badge.png" }] };

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "built-")); data = path.join(dir, "data"); lib = await openLibrary(data);
  await mkdir(path.join(data, "brands/acme"), { recursive: true });
  await writeFile(path.join(data, "brands/acme/brand.json"), JSON.stringify(brandJson));
  await writeFile(path.join(data, "brands/acme/logo.png"), await cut(600, 400));
  await writeFile(path.join(data, "brands/acme/badge.png"), await cut(400, 120));
  game = (await lib.saveGame({ provider: "IGT", title: "Lucky Fox" })).id;
  const files: Record<string, Buffer> = { "logo/logo.png": await cut(600, 300), "key-art/bg.png": await pic(1600, 1200), "other/Screenshots/Base.png": await pic(1920, 1080), "other/Screenshots/Base_French.png": await pic(1920, 1080), "symbols/a.png": await cut(300, 300), "symbols/b.png": await cut(300, 300), "symbols/c.png": await cut(300, 300) };
  for (const [p, b] of Object.entries(files)) await lib.saveAsset(game, p, Readable.from([b]));
  for (const p of ["Michigan", "Ontario"]) await setLive(lib, "acme", [[game, p]], true);
});
afterAll(async () => { await lib.close(); await rm(dir, { recursive: true, force: true }); });

const input = (part = {}) => {
  const b: any = { partner: "acme", gameId: game, market: "us", places: ["Michigan"], headline: "500 Bonus Spins", terms, sizes: Object.keys(SIZES), layout: "auto", art: {}, ...part };
  return parseInput({ lines: breakLines(b.headline), ...b });
};
const build = async (part = {}) => listBuilt(lib, { setId: await buildAds(lib, data, input(part)) });

describe("where games are live", () => {
  it("ticks and clears many boxes at once, and leaves every other box and partner alone", async () => {
    const two = (await lib.saveGame({ provider: "IGT", title: "Second Fox" })).id, gone = "00000000-0000-4000-8000-000000000000";
    const at = async (p: string) => Object.fromEntries(await liveGames(lib, p));
    await setLive(lib, "other", [[two, "Michigan"]], true);
    await setLive(lib, "acme", [[game, "Michigan"], [two, "Michigan"], [two, "Michigan"], [two, "New Jersey"], [gone, "Michigan"]], true);
    expect(await at("acme")).toEqual({ [game]: ["Michigan", "Ontario"], [two]: ["Michigan", "New Jersey"] });
    await setLive(lib, "acme", [[two, "Michigan"], [two, "New Jersey"]], false);
    expect(await at("acme")).toEqual({ [game]: ["Michigan", "Ontario"] });
    expect(await at("other")).toEqual({ [two]: ["Michigan"] });
  });
});

describe("building ads", () => {
  it("puts English gameplay first and leaves out nothing else that fits", async () => {
    const g = (await lib.gameById(game))!;
    expect(artFor(g.assets).screens.map((a) => a.path)).toEqual(["other/Screenshots/Base.png", "other/Screenshots/Base_French.png"]);
  });
  it("draws every size at its exact size, passing the checks, with and without a screenshot, in both markets", async () => {
    const screen = artFor((await lib.gameById(game))!.assets).screens[0].id;
    for (const part of [{ art: { screen } }, {}, { layout: "side", art: { screen } }, { market: "on", places: ["Ontario"], headline: "Play Your Favourites", terms: "", art: { screen } }]) {
      const ads = await build(part);
      expect(ads).toHaveLength(5);
      for (const a of ads) {
        expect(a.problems).toEqual([]);
        const m = await sharp(await readFile(path.join(data, "built", `${a.id}.png`))).metadata();
        expect([m.width, m.height]).toEqual([SIZES[a.size as SizeId].width, SIZES[a.size as SizeId].height]);
      }
    }
  }, 60_000);
  it("downloads only what is approved, and never approves what is held back", async () => {
    const [held] = await build({ places: ["New Jersey"], sizes: ["square"] });
    expect(held.problems.join()).toMatch(/New Jersey/);
    await expect(setApproved(lib, data, held.id, true)).rejects.toThrow(/held back/);
    const [ad] = await build({ sizes: ["square"] });
    await expect(builtFile(lib, data, ad.id, true)).rejects.toThrow(/Approve/);
    await setApproved(lib, data, ad.id, true);
    expect((await builtFile(lib, data, ad.id, true))!.name).toMatch(/^acme_lucky-fox_michigan_square_1080x1080_/);
    // The game leaves the state after approval.
    await setLive(lib, "acme", [[game, "Michigan"]], false);
    await expect(builtFile(lib, data, ad.id, true)).rejects.toThrow(/Michigan/);
    await setLive(lib, "acme", [[game, "Michigan"]], true);
  });
  it("stops the download when the partner's disclaimer changes", async () => {
    const [ad] = await build({ market: "on", places: ["Ontario"], headline: "Play Your Favourites", sizes: ["square"] });
    await setApproved(lib, data, ad.id, true);
    const at = path.join(data, "brands/acme/brand.json");
    await writeFile(at, JSON.stringify(brandJson).replace("1-866-531-2600", "1-800-555-0100"));
    await expect(builtFile(lib, data, ad.id, true)).rejects.toThrow(/disclaimer has changed/);
    await writeFile(at, JSON.stringify(brandJson));
  });
  it("holds back terms too long to read, and refuses placeholder kits", async () => {
    const [ad] = await build({ sizes: ["landscape"], terms: terms + " More conditions apply to this offer in every state.".repeat(30) });
    expect(ad.problems.join()).toMatch(/smaller than|fit/);
    const fake = (await lib.saveGame({ provider: "IGT", title: "Stand In", placeholder: true })).id;
    await expect(buildAds(lib, data, { ...input(), gameId: fake })).rejects.toThrow(/placeholder/i);
  });
});

describe("videos, UGC and playables", () => {
  let clip: string;
  const video = async (name: string, seconds: number, size: string) => {
    const file = path.join(dir, name);
    execFileSync(installed.path, ["-v", "error", "-f", "lavfi", "-i", `testsrc2=s=${size}:r=30:d=${seconds}`, "-f", "lavfi", "-i", `sine=d=${seconds}`, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", file]);
    return file;
  };
  const frame = () => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600">${[200, 600, 1000].map((x) => `<ellipse cx="${x}" cy="300" rx="150" ry="220" fill="none" stroke="#0a0" stroke-width="40"/>`).join("")}</svg>`)).png().toBuffer();
  beforeAll(async () => {
    await expect(buildAds(lib, data, input({ format: "video", sizes: ["square"] }))).rejects.toThrow(/not ready for video.*recording/);
    await lib.saveAsset(game, "recordings/play.mp4", createReadStream(await video("play.mp4", 11, "640x360")));
    await lib.saveAsset(game, "reel/frame.png", Readable.from([await frame()]));
    await lib.saveAsset(game, "key-art/bg.png", Readable.from([await pic(1600, 1200)]));
    for (const n of "defgh") await lib.saveAsset(game, `symbols/${n}.png`, Readable.from([await cut(300, 300)]));
    const file = await video("creator.mp4", 4, "360x640"), save = (agreed: boolean) => saveClip(lib, data, { partner: "acme", name: "creator.mp4", agreed }, createReadStream(file));
    await expect(save(false)).rejects.toThrow(/21 or older/);
    clip = (await save(true)).id;
  }, 60_000);

  it("draws a video after answering, with the disclaimer unchanged to the end", async () => {
    const [waiting] = await build({ format: "video", sizes: ["square", "landscape"], film: { structure: "cut" } });
    expect(waiting.state).toBe("making");
    await expect(setApproved(lib, data, waiting.id, true)).rejects.toThrow(/not finished/);
    await allDrawn();
    const ads = await listBuilt(lib, { setId: waiting.setId });
    expect(ads.map((a) => [a.size, a.state, a.problems])).toEqual([["square", "done", []]]);
    await setApproved(lib, data, ads[0].id, true);
    expect((await builtFile(lib, data, ads[0].id, true))!.name).toMatch(/_video_square_1080x1080_.*mp4$/);
  }, 120_000);
  it("refuses a starting point too close to the end of the recording", async () => {
    await expect(build({ format: "video", sizes: ["square"], film: { start: 5 } })).rejects.toThrow(/before 1\.\d seconds/);
  });
  it("makes UGC from a creator's clip, and stops its use once the clip is removed", async () => {
    const [{ setId }] = await build({ format: "ugc", sizes: ["square"], ugc: { clip, seconds: 3, hook: "My game tonight" } });
    await allDrawn();
    const [ad] = await listBuilt(lib, { setId });
    expect([ad.state, ad.problems]).toEqual(["done", []]);
    await setApproved(lib, data, ad.id, true);
    await deleteClip(lib, data, clip);
    await expect(builtFile(lib, data, ad.id, true)).rejects.toThrow(/clip has been removed/);
  }, 120_000);
  it("makes a playable, and asks for store links only where the network needs them", async () => {
    const [ad] = await build({ format: "playable", sizes: [] });
    expect([ad.size, ad.state, ad.problems]).toEqual(["any", "done", []]);
    await setApproved(lib, data, ad.id, true);
    expect((await builtFile(lib, data, ad.id, true, "moloco"))!.name).toMatch(/_playable_moloco_.*html$/);
    await expect(builtFile(lib, data, ad.id, true, "mraid")).rejects.toThrow(/links/);
    await expect(builtFile(lib, data, ad.id, true, "constructor")).rejects.toThrow(/Pick the ad network/);
  });
});
