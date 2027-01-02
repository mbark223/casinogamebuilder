import { describe, expect, it } from "vitest";
import { breakLines, checkDrawn, checkInput, EXTRAS, plainLines, recordingNeeded, type AdInput, type Drawn } from "@/lib/ad-rules";
import { parseBrand } from "@/lib/brand";

const terms = "New players only. Must be 21+ and in MI or NJ. 100 Bonus Spins per day. Full terms at example.com. Void where prohibited. Call 1-800-GAMBLER.";
const brand = parseBrand({ slug: "acme", name: "Acme Casino", markets: [
  { id: "us", name: "United States", places: "Michigan, New Jersey", offer: "required", offers: [{ headline: "500 Bonus Spins", terms }], callout: "Call 1-800-GAMBLER" },
  { id: "on", name: "Ontario", offer: "never", headlines: ["Play Your Favourites"], disclaimer: "Must be 21 or older.", badge: "badge.png" },
] });
const us = (part: Partial<AdInput> = {}): AdInput => {
  const headline = part.headline ?? "500 Bonus Spins";
  return { partner: "acme", gameId: "g", market: "us", places: ["Michigan"], headline, lines: breakLines(headline), terms, code: "", cta: "", starts: "", ends: "", sizes: ["square"], layout: "auto", art: { logo: "", background: "", screen: "", character: "" }, ...EXTRAS, ...part };
};
const on = (part: Partial<AdInput> = {}) => us({ market: "on", places: ["Ontario"], terms: "", headline: "Play Your Favourites", ...part });
const problems = (i: AdInput, live = ["Michigan", "New Jersey", "Ontario"]) => checkInput(i, brand, live, "2027-01-10").problems.join(" ");

describe("formats", () => {
  const ugc = (hook: string) => ({ format: "ugc" as const, ugc: { clip: "c", start: 0, seconds: 8, hook } });
  it("holds offer wording in a caption where offers are never allowed", () => {
    expect(problems(on(ugc("I got free spins")))).toMatch(/offer or reward/);
    expect(problems(on(ugc("My favourite game tonight")))).toBe("");
    // The caption is only on UGC, so one left over from an earlier choice does not count.
    expect(problems(on({ ...ugc("free spins"), format: "video" }))).toBe("");
  });
  it("always asks someone to listen to UGC", () => { expect(checkInput(on(ugc("")), brand, ["Ontario"], "2027-01-10").notes.join()).toMatch(/Listen/); });
  it("takes only real store links", () => {
    const link = (ios: string) => problems(on({ format: "playable", links: { ios, android: "" } }));
    expect(link("https://apps.apple.com/us/app/x/id1")).toBe("");
    for (const bad of ["https://example.com/", "javascript:alert(1)", "http://apps.apple.com/x", "https://apps.apple.com.evil.test/"]) expect(link(bad)).toMatch(/App Store link/);
  });
  it("knows how much gameplay each structure uses", () => {
    expect(recordingNeeded({ ...EXTRAS, format: "video" })).toBeCloseTo(9.3);
    expect(recordingNeeded({ ...EXTRAS, format: "ugc" })).toBeCloseTo(8.7);
  });
});

describe("words, dates and places", () => {
  it("passes a saved offer and an Ontario headline", () => {
    expect(problems(us())).toBe("");
    expect(problems(on())).toBe("");
  });
  it("holds an ad for a place where the game is not live, or that is not in the market", () => {
    expect(problems(us({ places: ["Michigan", "New Jersey"] }), ["Michigan"])).toMatch(/not have this game marked as live in New Jersey/);
    expect(problems(us({ places: [] }))).toMatch(/where/);
    expect(problems(us({ places: ["Ontario"] }))).toMatch(/not part of United States/);
  });
  it("needs an offer and its terms in the US", () => {
    expect(problems(us({ headline: "Play Your Favorites" }))).toMatch(/always need an offer/);
    expect(problems(us({ terms: "" }))).toMatch(/Add the terms/);
    expect(problems(us({ terms: "21+ in MI. Bonus spins." }))).toMatch(/1-800-GAMBLER.*Void.*full terms/);
    expect(problems(us({ places: ["New Jersey"], terms: terms.replace(" or NJ", "") }))).toMatch(/do not name New Jersey/);
  });
  it("catches terms that belong to another offer", () => {
    expect(problems(us({ terms: terms.replace("100 Bonus Spins per day", "100% deposit match") }))).toMatch(/promises spins/);
    expect(checkInput(us({ headline: "2,000 Bonus Spins" }), brand, ["Michigan"], "2027-01-10").notes.join(" ")).toMatch(/2,000/);
  });
  it("never lets offer wording into Ontario, in the headline, line breaks, button or code", () => {
    expect(problems(on({ headline: "Get 100 Free Spins" }))).toMatch(/"free"/);
    expect(problems(on({ headline: "100% Match" }))).toMatch(/match/);
    expect(problems(on({ cta: "Claim bonus" }))).toMatch(/"bonus"/);
    expect(problems(on({ code: "ABC" }))).toMatch(/promo code/);
    expect(problems(on({ lines: "Play Your\nFavourites\nRewards" }))).toMatch(/reward/i);
    expect(problems(on({ headline: "Play Your Favorites" }))).toMatch(/favourite/);
  });
  it("checks dates and letters the font does not have", () => {
    expect(problems(us({ ends: "2027-01-09" }))).toMatch(/passed/);
    expect(problems(us({ starts: "2027-02-02", ends: "2027-02-01" }))).toMatch(/before/);
    expect(problems(on({ headline: "Play 老虎机 Today" }))).toMatch(/font/);
  });
});

describe("the finished picture", () => {
  const text = (role: any, t: string, px = 20) => ({ role, text: t, px, left: 10, right: 500, bottom: 900 });
  const good = (): Drawn => ({ width: 1080, height: 1080, layout: "side", images: ["brand logo", "game logo", "badge"], enlarged: [], limits: { bottom: 1050, right: 1030 }, texts: [text("headline", "Play Your"), text("headline", "Favourites"), text("terms", "Must be 21"), text("terms", "or older.")] });
  const seen = (d: Drawn) => checkDrawn(d, brand.markets[1], on()).problems.join(" ");
  it("needs all of the disclaimer, the regulator logo, and readable print inside the edges", () => {
    expect(seen(good())).toBe("");
    expect(seen({ ...good(), texts: good().texts.slice(0, 3) })).toMatch(/full disclaimer/);
    expect(seen({ ...good(), images: ["brand logo", "game logo"] })).toMatch(/regulator logo/);
    expect(seen({ ...good(), texts: good().texts.map((t) => ({ ...t, px: 11 })) })).toMatch(/smaller than/);
    expect(seen({ ...good(), limits: { bottom: 800, right: 1030 } })).toMatch(/covers/);
  });
});

describe("headline lines", () => {
  it("breaks like the partner's own ads and keeps every word", () => {
    expect(breakLines("1,100 Bonus Spins Over Your First 10 Days")).toBe("1,100\nBonus Spins\n-Over Your First-\n10 Days");
    expect(breakLines("Play Today Ontario. All Your Favourite Games", ["Ontario"]).split("\n").slice(0, 2)).toEqual(["Play Today", "*Ontario*"]);
    for (const h of ["Acme Is Calling. Answer From Alberta. Download & Play Now", "$1,000 Deposit Match", "Go"]) expect(plainLines(breakLines(h)).join(" ")).toBe(h.replace(/\. /g, " "));
  });
});
