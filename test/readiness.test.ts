import { describe, expect, it } from "vitest";
import { readiness, summarize, type ReadinessAsset, type Format } from "@/lib/readiness";

const img = (path: string, o: Partial<ReadinessAsset> = {}): ReadinessAsset => ({
  path, category: path.split("/")[0] as ReadinessAsset["category"], kind: "image",
  width: 2000, height: 2000, transparent: true, duration: null, isBackground: false, ...o });
const rec = (duration: number | null) => img("recordings/play.mp4", { kind: "video", transparent: null, duration });
const symbols = (n: number) => Array.from({ length: n }, (_, i) => img(`symbols/s${i}.png`));
const logo = img("logo/logo.png");
const hero = img("key-art/hero.jpg", { transparent: false });
const bg = img("key-art/bg.jpg", { transparent: false, isBackground: true });
const frame = img("reel/frame.png");
const get = (a: ReadinessAsset[], f: Format) => readiness(a).find((r) => r.format === f)!;

describe("readiness", () => {
  it("has nothing ready for an empty kit", () => expect(readiness([]).every((r) => !r.ready)).toBe(true));
  it("static: logo, one key art, three symbols", () => {
    expect(get([logo, hero, ...symbols(3)], "static")).toMatchObject({ ready: true, missing: [] });
    expect(get([logo, hero, ...symbols(2)], "static").missing).toEqual(["1 more reel symbol (has 2 of 3)"]);
  });
  it("does not count a logo without transparency, and says why", () => {
    const r = get([img("logo/l.jpg", { transparent: false }), hero, ...symbols(3)], "static");
    expect(r.ready).toBe(false);
    expect(r.missing).toEqual(["a transparent logo (the one in the kit has a solid background)"]);
  });
  it("counts a symbol saved in several folders once", () => {
    expect(get([logo, hero, img("symbols/PNG/wild.png"), img("symbols/WEBP/wild.webp"), img("symbols/a.png")], "static").missing).toEqual(["1 more reel symbol (has 2 of 3)"]);
  });
  it("ignores files kept in other", () => expect(get([img("other/logo.png"), img("other/art.png")], "dynamic").missing[0]).toBe("a logo"));
  it("counts size variants of one symbol once", () => {
    expect(get([logo, hero, img("symbols/a.png"), img("symbols/a@2x.png"), img("symbols/a.webp")], "static").ready).toBe(false);
  });
  it("does not count source files such as PSDs", () => {
    expect(get([img("logo/l.psd", { kind: "other", transparent: null }), hero, ...symbols(3)], "static").missing).toEqual(["a logo"]);
  });
  it("dynamic: key art must be large enough to crop", () => {
    expect(get([logo, hero], "dynamic").ready).toBe(true);
    const r = get([logo, img("key-art/h.jpg", { width: 1200, height: 628 })], "dynamic");
    expect(r.missing).toEqual(["key art of at least 1200 × 1080 px (largest is 1200 × 628)"]);
  });
  it("video: a logo and a 10 second recording, without key art or symbols", () => {
    const base = [logo, hero, ...symbols(3)];
    expect(get([...base, rec(10)], "video").ready).toBe(true);
    expect(get([...base, rec(9.9)], "video").missing).toEqual(["a recording of 10 seconds or more (longest is 9.9)"]);
    expect(get([...base, rec(null)], "video").missing).toEqual(["a recording whose length can be read"]);
    expect(get([logo, rec(12)], "video").ready).toBe(true);
    expect(get([hero, rec(12)], "video").missing).toEqual(["a logo"]);
  });
  it("ugc: logo and any recording", () => {
    expect(get([logo, rec(3)], "ugc").ready).toBe(true);
    expect(get([logo], "ugc").missing).toEqual(["a gameplay recording"]);
  });
  it("playable: logo, background, reel frame, eight symbols", () => {
    expect(get([logo, bg, frame, ...symbols(8)], "playable").ready).toBe(true);
    expect(get([logo, hero, frame, ...symbols(8)], "playable").missing).toEqual(["a background (mark a key art file as one)"]);
    expect(get([logo, bg, ...symbols(5)], "playable").missing).toEqual(["a reel frame", "3 more reel symbols (has 5 of 8)"]);
  });
});

it("summarizes readiness in a sentence", () => {
  expect(summarize(readiness([logo, hero, bg, frame, rec(20), ...symbols(5)])))
    .toBe("Static, dynamic, video and UGC ready. Playable needs 3 more reel symbols (has 5 of 8).");
  expect(summarize(readiness([]))).toBe("Not ready for any format yet.");
  expect(summarize(readiness([logo, bg, frame, rec(20), ...symbols(8)]))).toBe("Ready for every format.");
});
