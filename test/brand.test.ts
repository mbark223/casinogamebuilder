import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { bannedWords, listBrands, parseBrand, readBrand, brandFile, saveBrand } from "@/lib/brand";

const us = { id: "us", name: "United States", places: "MI, NJ", offer: "required", offers: [{ headline: "100 Bonus Spins", terms: "New players only. 21+." }] };
const on = { id: "on", name: "Ontario", places: "Ontario", offer: "never", headlines: ["Play Today Ontario"], disclaimer: "Must be 21 or older.", badge: "on.png" };
const brand = (over = {}) => ({ slug: "test-casino", name: "Test Casino", updated: "2026-12-30", colors: [{ name: "Red", hex: "#A71E40" }], fonts: [], logos: [], rules: [], guides: [], safeZones: [], markets: [us, on], ...over });

describe("brand record", () => {
  it("accepts a market with an offer and a market without", () => {
    expect(parseBrand(brand()).markets.map((m) => m.offer)).toEqual(["required", "never"]);
  });
  it("refuses a market that needs an offer and has none", () => {
    expect(() => parseBrand(brand({ markets: [{ ...us, offers: [] }] }))).toThrow("United States ads always need an offer");
  });
  it("refuses an offer without its own terms", () => {
    expect(() => parseBrand(brand({ markets: [{ ...us, offers: [{ headline: "100 Bonus Spins", terms: " " }] }] }))).toThrow("terms");
  });
  it("refuses an offer in a market that can never have one", () => {
    expect(() => parseBrand(brand({ markets: [{ ...on, offers: us.offers }] }))).toThrow("Ontario ads can never have an offer");
  });
  it("refuses reward or offer wording in a headline there", () => {
    expect(() => parseBrand(brand({ markets: [{ ...on, headlines: ["Get rewards today"] }] }))).toThrow('"rewards"');
  });
  it("refuses a market with no disclaimer", () => {
    expect(() => parseBrand(brand({ markets: [{ ...on, disclaimer: "" }] }))).toThrow("disclaimer");
  });
  it("keeps guides with their example clips", () => {
    const guides = [{ title: "Motion ads", points: ["Show the disclaimer on every frame.", " "], examples: [{ file: "a.mp4", name: "Clip" }] }];
    expect(parseBrand(brand({ guides })).guides).toEqual([{ title: "Motion ads", points: ["Show the disclaimer on every frame."], examples: [{ file: "a.mp4", name: "Clip" }] }]);
    expect(() => parseBrand(brand({ guides: [{ title: "", points: [] }] }))).toThrow("title");
  });
  it("refuses a slug or file name that could leave the brand folder", () => {
    expect(() => parseBrand(brand({ slug: "../x" }))).toThrow();
    expect(() => parseBrand(brand({ markets: [us, { ...on, badge: "../../secret.png" }] }))).toThrow("file name");
  });
});

describe("reward and offer wording", () => {
  it("finds it in any form", () => {
    for (const s of ["1,100 BONUS SPINS", "Free spins", "100% deposit match", "Palace Rewards", "Reward Credits", "Special offers inside", "Use promo code", "$10 on us", "Cash back"]) expect(bannedWords(s), s).not.toEqual([]);
  });
  it("allows the headlines used in Canada", () => {
    for (const s of ["Play Today Ontario. All Your Favourite Games", "Download & Play Only What We Can Offer", "The Palace Is Yours. A Royal Way To Play Your Favourites"]) expect(bannedWords(s), s).toEqual([]);
  });
});

describe("brand folder", () => {
  const setup = async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "brand-")), from = path.join(dir, "in"), data = path.join(dir, "data");
    await mkdir(from);
    await writeFile(path.join(from, "brand.json"), JSON.stringify(brand()));
    return { from, data };
  };
  it("saves a brand with its files and reads it back", async () => {
    const { from, data } = await setup();
    await writeFile(path.join(from, "on.png"), "png");
    await writeFile(path.join(from, "notes.txt"), "private");
    await saveBrand(from, data);
    expect((await listBrands(data)).map((b) => b.name)).toEqual(["Test Casino"]);
    expect((await readBrand(data, "test-casino"))?.markets).toHaveLength(2);
    expect(await brandFile(data, "test-casino", "on.png")).toBe(path.join(data, "brands", "test-casino", "on.png"));
    expect(await brandFile(data, "test-casino", "brand.json")).toBeNull();
    expect(await brandFile(data, "test-casino", "../../x")).toBeNull();
  });
  it("needs and serves the files its guides name", async () => {
    const { from, data } = await setup();
    await writeFile(path.join(from, "brand.json"), JSON.stringify(brand({ markets: [us], guides: [{ title: "Motion", examples: [{ file: "a.mp4", name: "Clip" }] }] })));
    await expect(saveBrand(from, data)).rejects.toThrow("a.mp4");
    await writeFile(path.join(from, "a.mp4"), "mp4");
    await saveBrand(from, data);
    expect(await brandFile(data, "test-casino", "a.mp4")).not.toBeNull();
  });
  it("names a missing file and saves nothing", async () => {
    const { from, data } = await setup();
    await expect(saveBrand(from, data)).rejects.toThrow("on.png");
    expect(await listBrands(data)).toEqual([]);
  });
  it("has no brands before one is loaded", async () => {
    expect(await listBrands("/nonexistent")).toEqual([]);
    expect(await readBrand("/nonexistent", "../etc")).toBeNull();
  });
});
