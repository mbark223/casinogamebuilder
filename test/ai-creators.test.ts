import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import installed from "@ffmpeg-installer/ffmpeg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { priceCreator, refreshCreators, startCreator } from "@/lib/ai-creators";
import { parseBrand } from "@/lib/brand";
import { deleteClip, listClips, readClip } from "@/lib/creators";
import { Fal, settings } from "@/lib/fal";
import { openLibrary, type Library } from "@/lib/library";
import { AI_MODELS, buildCreatorPrompt, checkClaims, checkLook, checkScript, checkSpoken } from "@/lib/persona";

describe("what an AI creator may say", () => {
  it("never claims to be a player or promises winnings", () => {
    for (const bad of ["I won big last night on this", "This is my favourite game", "I've been playing all week", "People won big here", "It's risk-free fun"]) expect(checkClaims(bad), bad).not.toEqual([]);
    expect(checkClaims("Have you seen Cash Machine? It's on Acme. Take a look.")).toEqual([]);
  });
  it("keeps offers out of Ontario and Alberta, spoken numbers too", () => {
    for (const bad of ["Get a bonus when you join today", "Two hundred spins are waiting here"]) { expect(checkScript(bad, 8, "Ontario").join()).toMatch(/offer or reward/); expect(checkScript(bad, 8, null)).toEqual([]); }
  });
  it("counts the words that fit", () => { expect(checkScript("one two three four five six seven eight nine ten eleven twelve", 4, null).join()).toMatch(/12 words. About 10 fit/); });
  it("describes only invented people over 30", () => {
    for (const bad of ["young woman", "college student", "22 years old", "looks like a famous singer", "teenager"]) expect(checkLook(bad), bad).not.toEqual([]);
    expect(checkLook("short graying hair, glasses, denim shirt")).toEqual([]);
  });
  it("holds an ad whose creator strays from the words or the headline", () => {
    const script = "Have you seen Fox? It's on Acme. Take a look.", clip = (heard: string | null) => ({ script, heard });
    expect(checkSpoken(clip(script), "500 Bonus Spins", "", null).problems).toEqual([]);
    expect(checkSpoken(clip("Have you seen Fox? Get 1,000 spins."), "500 Bonus Spins", "", null).problems.join()).toMatch(/1000/);
    expect(checkSpoken(clip("Have you seen Fox? I won on it."), "500 Bonus Spins", "", null).problems).toHaveLength(2);
    expect(checkSpoken(clip("Have you seen Fox? Grab a bonus."), "Play", "", "Ontario").problems.join()).toMatch(/Ontario/);
    expect(checkSpoken(clip(script), "Play", "My favourite game", "Ontario").problems.join()).toMatch(/"My"/);
    expect(checkSpoken(clip(null), "Play", "", null).notes.join()).toMatch(/listen/);
  });
});

describe("making an AI creator on fal", () => {
  const brand = parseBrand({ slug: "acme", name: "Acme", markets: [{ id: "us", name: "United States", places: "Michigan", offer: "required", offers: [{ headline: "500 Bonus Spins", terms: "t" }] }, { id: "on", name: "Ontario", offer: "never", headlines: ["Play"], disclaimer: "d" }] });
  const script = "Have you seen Fox? It's on Acme. Take a look.", order = { market: "us", model: AI_MODELS[0].id, age: "forties", place: "sofa", mood: "calm", look: "", script, seconds: 6 };
  let dir: string, data: string, lib: Library, server: Server, base: string, seen: { url: string; body: any }[], quote: any, done: boolean, said: any, video: Buffer;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "ai-")); data = path.join(dir, "data"); lib = await openLibrary(data);
    execFileSync(installed.path, ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=6", "-f", "lavfi", "-i", "sine=d=6", "-c:a", "aac", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", path.join(dir, "v.mp4")]);
    video = await readFile(path.join(dir, "v.mp4"));
    server = createServer(async (req, res) => {
      const parts: Buffer[] = []; for await (const c of req) parts.push(c as Buffer);
      const url = req.url!, send = (code: number, o: unknown) => res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(o));
      seen.push({ url, body: req.headers["content-type"] === "application/json" && parts.length ? JSON.parse(Buffer.concat(parts).toString()) : Buffer.concat(parts) });
      if (url.includes("/pricing/")) return send(200, quote);
      if (url.startsWith("/storage/")) return send(200, { file_url: "https://cdn.test/speech.mp3", upload_url: `${base}/put` });
      if (url === "/put") return res.writeHead(200).end();
      if (url === "/v.mp4") return res.writeHead(200).end(video);
      if (url.includes("speech-to-text")) return send(200, said);
      if (url.endsWith("/status")) return send(200, { status: done ? "COMPLETED" : "IN_PROGRESS" });
      if (req.method === "GET") return send(200, { video: { url: `${base}/v.mp4` } });
      send(200, { request_id: "d7e6c0f3-6699-4f6c" });
    }).listen(0, "127.0.0.1");
    await new Promise((ok) => server.once("listening", ok));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => { server.close(); await lib.close(); await rm(dir, { recursive: true, force: true }); });
  beforeEach(() => { seen = []; quote = { status: "complete", cost_total: "1.67" }; done = true; said = { text: script }; });
  const s = () => settings({ FAL_KEY: "id:secret", FAL_TEST_URL: base }), fal = () => new Fal(s(), async () => {});
  const paid = () => seen.filter((r) => r.url === `/${AI_MODELS[0].id}` || r.url === `/${AI_MODELS[1].id}`);

  it("checks the words before asking fal anything", async () => {
    await expect((async () => priceCreator({ ...order, script: "I won so much on this game" }, brand, fal(), s()))()).rejects.toThrow(/talk about itself/);
    await expect(startCreator(lib, brand, { ...order, market: "on", script: "Come get a free bonus today", agreedUsd: 9 }, fal(), s())).rejects.toThrow(/Ontario/);
    expect(seen).toEqual([]);
  });
  it("starts nothing without a price that someone accepted", async () => {
    expect(await priceCreator(order, brand, fal(), s())).toEqual({ usd: 1.68, about: false });
    await expect(startCreator(lib, brand, { ...order, agreedUsd: 1 }, fal(), s())).rejects.toThrow(/price is now \$1\.68/);
    await expect(startCreator(lib, brand, { ...order, agreedUsd: 9 }, fal(), { ...s(), maxUsd: 1 })).rejects.toThrow(/limit/);
    expect(paid()).toEqual([]);
  });
  it("falls back to fal's price list only for a model that has one", async () => {
    quote = { status: "unavailable" };
    expect(await priceCreator({ ...order, model: AI_MODELS[1].id, seconds: 8 }, brand, fal(), s())).toEqual({ usd: 0.71, about: true });
    await expect(priceCreator(order, brand, fal(), s())).rejects.toThrow(/did not give a price/);
  });
  it("makes one clip, saves it, and writes down what it says", async () => {
    done = false;
    const { id } = await startCreator(lib, brand, { ...order, agreedUsd: 1.68 }, fal(), s());
    expect(paid()).toHaveLength(1);
    expect(paid()[0].body).toMatchObject({ aspect_ratio: "9:16", duration: "6", generate_audio: true });
    expect((await refreshCreators(lib, data, "acme", fal()))[0].state).toBe("waiting");
    expect(await readClip(lib, data, id)).toBeNull();
    await deleteClip(lib, data, id);
    done = true; said = { text: "Have you seen Fox?" };
    const [clip] = await refreshCreators(lib, data, "acme", fal());
    expect(clip).toMatchObject({ id, state: "ready", width: 360, ai: { heard: "Have you seen Fox?", script, usd: 1.68 } });
    expect(seen.find((r) => r.url === "/put")!.body.length).toBeGreaterThan(20_000);
    expect(seen.find((r) => r.url.includes("speech-to-text"))!.body.audio_url).toBe("https://cdn.test/speech.mp3");
    await deleteClip(lib, data, id);
    expect(await listClips(lib, "acme")).toEqual([]);
  });
  it("asks for an invented adult and only the written words", () => {
    const p = buildCreatorPrompt({ ...order, age: "forties", place: "sofa", mood: "calm" });
    expect(p).toContain(`"${script}"`); expect(p).toMatch(/resembles no real/);
  });
});
