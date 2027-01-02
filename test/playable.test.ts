import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { forNetwork, openings, pickFrame, plainSymbols, snapchatZip, topSymbol } from "@/lib/playable";

const svg = (body: string, w = 1200, h = 600) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)).png().toBuffer();
const three = () => svg([200, 600, 1000].map((x) => `<ellipse cx="${x}" cy="300" rx="150" ry="220" fill="none" stroke="#0a0" stroke-width="40"/>`).join(""));

describe("reel frames", () => {
  it("finds one opening per reel, left to right, and not the space outside", async () => {
    const o = await openings(await three());
    expect(o).toHaveLength(3);
    expect(o[0].x).toBeCloseTo((200 - 130) / 1200, 1);
    expect(o.map((x) => x.x)).toEqual([...o.map((x) => x.x)].sort((a, b) => a - b));
    expect(await pickFrame([await three()])).toMatchObject({ columns: 3, rows: 1 });
  });
  it("splits one wide opening into a grid of reels", async () => {
    expect(await pickFrame([await svg('<rect x="20" y="20" width="1160" height="560" fill="none" stroke="#a00" stroke-width="40"/>')])).toMatchObject({ columns: 5, rows: 3 });
  });
  it("refuses frames that would hide the reels", async () => { await expect(pickFrame([await svg('<rect width="1200" height="600" fill="#a00"/>')])).rejects.toThrow(/openings/); });
});

describe("the last spin", () => {
  const top = (...names: string[]) => topSymbol(names.map((n) => ({ path: `symbols/${n}.png` })))?.path;
  it("lines up the game's top symbol, or its highest number, never a zero", () => {
    expect(top("low_1", "SYMBOL_Fox_top_1", "hig_1")).toMatch(/top_1/);
    expect(top("00_RED", "10_GREEN", "5_GREEN")).toMatch(/10_/);
    expect(top("a", "b")).toMatch(/a/);
  });
});

describe("playable files", () => {
  const html = '<html><!--NETWORK--><img src="data:image/webp;base64,AAAA"><img src="data:image/webp;base64,AAAA"></html>', links = { ios: "https://apps.apple.com/x</script>", android: "https://play.google.com/y" };
  it("opens the store the way each network asks", () => {
    expect(forNetwork(html, "mraid", links)).toContain('src="mraid.js"');
    expect(forNetwork(html, "mraid", links).split("</script>")).toHaveLength(3);
    for (const n of ["meta", "moloco"] as const) { const page = forNetwork(html, n, links); expect(page).toContain("FbPlayableAd.onCTAClick()"); expect(page).not.toMatch(/mraid|https:/); }
    expect(forNetwork(html, "snapchat", links)).toContain("function snapchatCta()");
  });
  it("gives Snapchat separate files, each once", async () => {
    const zip = (await snapchatZip(html, "fox-1")).toString("latin1");
    expect(zip).toContain("index.html"); expect(zip).toContain("fox-1/1.webp"); expect(zip).not.toContain("fox-1/2.webp");
  });
  it("leaves out glows and blurs while enough plain symbols remain", () => {
    const all = ["a", "b", "c", "d", "e", "a_blur", "b_gleam04"].map((n) => ({ path: `symbols/${n}.png` }));
    expect(plainSymbols(all)).toHaveLength(5);
    expect(plainSymbols(all.slice(3))).toHaveLength(4);
  });
});
