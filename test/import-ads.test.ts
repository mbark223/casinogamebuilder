import { describe, expect, it } from "vitest";
import { frame, parseFixes, toAd, type ShareFile } from "@/lib/import-ads";

const none = parseFixes({});
const image = (over = {}): ShareFile => ({ id: "f1", name: "acme_1100bonusspins_static_9x16.png", filetype: "image/png", insertedAt: "2026-12-01T10:00:00Z", media: { metadata: { originalWidth: 1080, originalHeight: 1920 }, imageTranscodes: [{ key: "image_small", streamUrl: "https://x.example/s" }, { key: "image_full", streamUrl: "https://x.example/f" }], original: { filesizeInBytes: 5 } }, ...over });
const video = (over = {}): ShareFile => image({ id: "f2", name: "acme_on_video_1x1.mp4", filetype: "video/mp4", media: { metadata: {}, duration: 12.04, videoTranscodes: [{ key: "video_h264_180", streamUrl: "https://x.example/v" }], thumbScrubSprite: { frames: 100, tileX: 10, tileY: 10, streamUrl: "https://x.example/t" } }, ...over });
const to = (f: ShareFile, fixes = none, p = ["Acme - Single Game (Fox Run)"], root = "Casino") => toAd(f, root, p, "https://share.example/abc/", fixes);

describe("turning a shared file into an ad", () => {
  it("records a static with where to get its preview", () => {
    const r = to(image())!;
    expect(r.ad).toMatchObject({ id: "f1", campaign: "Acme - Single Game (Fox Run)", made: "2026-12-01", games: ["Fox Run"], market: "us", format: "static", width: 1080, still: "f1.webp", clip: "", link: "https://share.example/abc/view/f1" });
    expect(r.still).toEqual({ url: "https://x.example/f" });
  });
  it("records a video with its end frame and small clip", () => {
    const r = to(video())!;
    expect(r.ad).toMatchObject({ format: "video", market: "on", seconds: 12, still: "f2.webp", clip: "f2.mp4" });
    expect([r.still, r.clip]).toEqual([{ url: "https://x.example/t", tiles: [10, 10], tile: 99 }, "https://x.example/v"]);
  });
  it("leaves out design files", () => { expect(to(image({ filetype: "image/vnd.adobe.photoshop", name: "a.psd" }))).toBeNull(); });
  it("keeps tappable playables, which have no preview", () => {
    expect(to(image({ name: "Fox Run - IronSource.zip", filetype: "application/zip", media: {} }), none, ["Fox"], "Playables")!.ad).toMatchObject({ format: "playable", place: "Interactive", still: "" });
    expect(to(image({ name: "templates.zip", filetype: "application/zip", media: {} }))).toBeNull();
  });
  it("counts everything in a playables folder as a playable", () => { expect(to(video(), none, ["Fox"], "Playables")!.ad.format).toBe("playable"); });
  it("applies the fixes: campaign, then file, then game names", () => {
    const fixes = parseFixes({ campaigns: { "Acme Reddit": { games: ["Fx"], market: "ab" } }, files: [{ match: "owl", games: ["Owl"], warning: "Wrong terms" }, { match: "junk", skip: true }], games: { Fx: ["Fox Run"], Owl: ["Owl's Gold"] } });
    expect(to(image({ name: "a.png" }), fixes, ["Acme Reddit"])!.ad).toMatchObject({ games: ["Fox Run"], market: "ab", warning: "" });
    expect(to(image({ name: "OWL.png" }), fixes, ["Acme Reddit"])!.ad).toMatchObject({ games: ["Owl's Gold"], market: "ab", warning: "Wrong terms" });
    expect(to(image({ name: "junk.png" }), fixes)).toBeNull();
  });
  it("matches a fix against folders too, so one ad can be singled out", () => {
    const fixes = parseFixes({ files: [{ match: "^Turtle/US/", warning: "Old terms" }] });
    expect(to(image(), fixes, ["Turtle", "US"])!.ad.warning).toBe("Old terms");
    expect(to(image(), fixes, ["Turtle", "ON"])!.ad.warning).toBe("");
  });
});

describe("cutting one frame from a preview sheet", () => {
  it("skips the thin lines between frames", () => { expect(frame(2709, 4809, [10, 10], 99)).toEqual({ left: 2439, top: 4329, width: 270, height: 480 }); });
  it("works on a sheet without lines", () => { expect(frame(100, 50, [10, 5], 12)).toEqual({ left: 20, top: 10, width: 10, height: 10 }); });
});
