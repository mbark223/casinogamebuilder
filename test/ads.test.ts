import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { adFile, countBy, describeAd, filterAds, groupAds, listAds, parseAds, sameGame, saveAds, type Ad } from "@/lib/ads";

const about = (...p: string[]) => describeAd(p, "image/png", 1080, 1920);

describe("reading an ad's name", () => {
  it.each([
    [["Acme – Single Game (Fox Run)", "US", "acme_1100bonusspins_static.png"], ["Fox Run"]],
    [["Acme - Single Game - Fox Run", "a.png"], ["Fox Run"]],
    [["Acme - Dual Game (Fox Run & Owl's Gold) no WV", "a.png"], ["Fox Run", "Owl's Gold"]],
    [["Acme US - Triple Game: Fox Run x Owl's Gold x Bees", "a.png"], ["Fox Run", "Owl's Gold", "Bees"]],
    [["Acme - Single Game (Fox Run) - All but ON - 6/4", "a.png"], ["Fox Run"]],
    [["Acme US - UAC Resize (Fox Run)", "a.png"], ["Fox Run"]],
    [["Acme US - Holiday Theme", "a.png"], []],
    [["Acme US - Prizefest (Week 6)", "a.png"], []],
  ])("finds the games in %j", (p, games) => { expect(about(...p).games).toEqual(games); });

  it.each([
    [["Acme (Fox Run)", "US", "a.png"], "us"], [["Acme (Fox Run)", "Alberta", "a.png"], "ab"], [["Acme", "Summer Theme ON", "a.png"], "on"],
    [["Acme US & ON", "acme_cas_on_fox.png"], "on"], [["Acme", "acme_alberta_fox.png"], "ab"], [["Acme", "acme_mi_fox.png"], "us"],
    [["Acme", "acme_100%depositmatch_fox.png"], "us"], [["Acme", "acme_1100bonusspins_fox.png"], "us"],
    [["Acme ON - Fox", "150x50.png"], "on"], [["Acme (Fox) - All but ON", "fox.png"], ""], [["Acme US & ON", "fox.png"], ""],
    [["Acme", "Play on the go.png"], ""],
  ])("finds the market in %j", (p, market) => { expect(about(...p).market).toBe(market); });

  it("tells formats apart", () => {
    expect(about("Acme", "a_static_9x16.png").format).toBe("static");
    expect(describeAd(["Acme", "a.mp4"], "video/mp4", 1080, 1080).format).toBe("video");
    expect(describeAd(["Acme", "a.gif"], "image/gif", 970, 90).format).toBe("banner");
    expect(describeAd(["Playables", "Fox", "a.mp4"], "video/mp4", 1080, 1920).format).toBe("playable");
  });
  it("takes the size from the name when the file does not say", () => {
    expect(describeAd(["Acme", "a_video_9x16_v2.mp4"], "video/mp4", 0, 0)).toMatchObject({ width: 1080, height: 1920 });
    expect(describeAd(["Acme", "a_1200x628.png"], "image/png", 0, 0)).toMatchObject({ width: 1200, height: 628 });
    expect(describeAd(["Acme", "a.png"], "image/png", 0, 0)).toMatchObject({ width: 0, height: 0 });
  });
  it("notes where it runs", () => {
    expect(about("Acme", "a_tt_static_9x16.png").place).toBe("TikTok");
    expect(describeAd(["Acme", "a_snaptile_360x600.png"], "image/png", 360, 600).place).toBe("Snapchat");
    expect(about("Acme", "a_static_9x16.png").place).toBe("");
  });
});

const ad = (over: Partial<Ad> = {}): Ad => ({ id: "a1", name: "a.png", campaign: "Fox launch", made: "2026-12-01", games: ["Fox Run"], market: "us", format: "static", place: "", width: 1080, height: 1920, seconds: 0, still: "a1.webp", clip: "", link: "https://example.com/a1", warning: "", ...over });

describe("choosing ads", () => {
  const all = [ad(), ad({ id: "a2", market: "on", format: "video" }), ad({ id: "a3", games: ["Owl's Gold", "Fox Run"], campaign: "Both", made: "2026-12-05" }), ad({ id: "a4", games: [], campaign: "Holiday", made: "2025-12-05", market: "" })];
  const ids = (f: Parameters<typeof filterAds>[1]) => filterAds(all, f).map((a) => a.id);
  it("filters by game, market and format together", () => {
    expect(ids({ game: "Fox Run" })).toEqual(["a1", "a2", "a3"]);
    expect(ids({ game: "Fox Run", market: "on", format: "video" })).toEqual(["a2"]);
    expect(ids({ game: "", market: "", format: "" })).toHaveLength(4);
  });
  it("finds ads with no game or no market named", () => {
    expect(ids({ game: "none" })).toEqual(["a4"]);
    expect(ids({ market: "none" })).toEqual(["a4"]);
  });
  it("groups by campaign, newest first", () => {
    expect(groupAds(all).map((g) => [g.campaign, g.ads.length])).toEqual([["Both", 1], ["Fox launch", 2], ["Holiday", 1]]);
  });
  it("counts choices", () => { expect(countBy(all, (a) => a.games)).toEqual([["Fox Run", 3], ["Owl's Gold", 1]]); });
  it("matches a game however its title is typed", () => {
    expect(sameGame("Fox N' Owl™", "fox n owl")).toBe(true);
    expect(sameGame("Fox Run", "Triple Fox Run")).toBe(false);
  });
});

describe("ads on disk", () => {
  it("saves, lists by partner, and serves only named previews", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "ads-"));
    await mkdir(path.join(dir, "ads", "acme", "previews"), { recursive: true });
    await writeFile(path.join(dir, "ads", "acme", "previews", "a1.webp"), "x");
    await saveAds(dir, "acme", [ad(), ad({ id: "a2", still: "" })]);
    expect((await listAds(dir, "acme")).map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(await listAds(dir, "other")).toEqual([]);
    expect(await listAds(dir, "../acme")).toEqual([]);
    expect(adFile(dir, "acme", "a1.webp")).toBe(path.join(dir, "ads", "acme", "previews", "a1.webp"));
    for (const f of ["../ads.json", "ads.json", "a/b.webp", ""]) expect(adFile(dir, "acme", f), f).toBeNull();
    expect(adFile(dir, "../x", "a1.webp")).toBeNull();
    await rm(dir, { recursive: true });
  });
  it("refuses a link that is not a web address", () => {
    expect(() => parseAds([ad({ link: "javascript:alert(1)" })])).toThrow("link");
  });
});
