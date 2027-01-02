import { describe, expect, it } from "vitest";
import { EXTRAS } from "@/lib/ad-rules";
import { stillNeeded } from "@/lib/needs";

const about = { offer: "required" as const, clips: [{ id: "c", seconds: 8, state: "ready" }], recordings: [{ id: "r", seconds: 30 }, { id: "short", seconds: 4 }], logos: 1 };
const full = { format: "ugc" as const, places: ["Michigan"], headline: "500 Bonus Spins", terms: "Terms", sizes: ["story" as const], film: { ...EXTRAS.film, recording: "r" }, ugc: { ...EXTRAS.ugc, clip: "c", seconds: 8 } };
const needs = (f = {}, a = {}) => stillNeeded({ ...full, ...f }, { ...about, ...a }).map((n) => `${n.at}: ${n.say}`);

describe("what an ad still needs", () => {
  it("is nothing when everything is there, in every format", () => {
    for (const format of ["static", "video", "ugc", "playable"] as const) expect(needs({ format, sizes: format === "static" ? ["square"] : ["story"] })).toEqual([]);
  });
  it("names the creator's clip for UGC: none yet, being made, or not picked", () => {
    const ugc = { ...full.ugc, clip: "" };
    expect(needs({ ugc }, { clips: [] })).toEqual(["clip: Add a creator's clip. Make one with AI or upload one."]);
    expect(needs({ ugc }, { clips: [{ id: "w", seconds: 8, state: "waiting" }] })[0]).toMatch(/still being made/);
    expect(needs({ ugc })).toEqual(["clip: Pick one of the creator's clips."]);
    expect(needs({ ugc, format: "video" }, { clips: [] })).toEqual([]);
  });
  it("names too little gameplay, and how to get round it", () => {
    expect(needs({ film: { ...full.film, recording: "short" } })[0]).toMatch(/^recording: Pick a gameplay recording of 8\.\d seconds or more/);
    expect(needs({ film: { ...full.film, start: 28 } })[0]).toMatch(/^recording: Start the gameplay earlier/);
    expect(needs({ film: { ...full.film, recording: "short" } }, { recordings: [{ id: "short", seconds: 7 }] })[0]).toMatch(/^clip: Use fewer seconds/);
  });
  it("names the rest, in page order, and asks for terms only with an offer", () => {
    expect(needs({ places: [], headline: " ", terms: "", sizes: [] }, { logos: 0 }).map((n) => n.split(":")[0])).toEqual(["market", "copy", "copy", "pictures", "sizes"]);
    expect(needs({ terms: "" }, { offer: "never" })).toEqual([]);
    expect(needs({ ugc: { ...full.ugc, start: 3 } })[0]).toMatch(/Use less of the creator's clip/);
  });
});
