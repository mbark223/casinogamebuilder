import { createServer, type Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parseOrder, priceOf, refreshClips, startClip } from "@/lib/clips";
import { Higgsfield, settings } from "@/lib/higgsfield";
import { openLibrary, type Game, type Library } from "@/lib/library";
import { newFamilies } from "@/lib/motion";

type Seen = { method: string; url: string; headers: Record<string, any>; body: Buffer };
let dir: string, lib: Library, server: Server, base: string, seen: Seen[], usd: string, rates: string, status: any, startCodes: number[];
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "clips-"));
  lib = await openLibrary(path.join(dir, "data"));
  server = createServer(async (req, res) => {
    const parts: Buffer[] = []; for await (const c of req) parts.push(c as Buffer);
    seen.push({ method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(parts) });
    const send = (code: number, o: unknown) => res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(o));
    if (req.url!.startsWith("/estimate/")) return send(200, rates ? { type: "description", pricing_description: rates } : { usd });
    if (req.url === "/files/generate-upload-url") return send(200, { public_url: "https://cdn.test/kit.jpg", upload_url: `${base}/put`, upload_headers: { "Content-Type": "image/jpeg", "x-amz-tagging": "retention=temporary" } });
    if (req.url === "/put") return res.writeHead(200).end();
    if (req.url === "/video.mp4") return res.writeHead(200).end("the video");
    if (req.url!.endsWith("/status")) return send(200, status);
    if (req.method === "DELETE") return send(200, {});
    const code = startCodes.shift() ?? 200;
    return send(code, code === 200 ? { status: "queued", request_id: "d7e6c0f3-6699-4f6c" } : { detail: "no" });
  }).listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.close(); await lib.close(); await rm(dir, { recursive: true, force: true }); });
beforeEach(() => { seen = []; usd = "0.93"; rates = ""; status = { status: "in_progress" }; startCodes = []; });

const env = (more = {}) => settings({ HF_CREDENTIALS: "id:secret", HIGGSFIELD_API_URL: base, ...more });
const api = (s = env()) => new Higgsfield(s, async () => {});
const order = { model: "bytedance/seedance-2.6/image-to-video", move: "alive", shape: "9:16", seconds: 5, resolution: "720p", direction: "" };
const starts = () => seen.filter((r) => r.method === "POST" && r.url.startsWith("/bytedance"));
let n = 0;
async function kit(placeholder = true, alpha = 1): Promise<{ game: Game; assetId: string }> {
  const g = await lib.saveGame({ provider: "Test", title: `Game ${++n}`, placeholder });
  const png = await sharp({ create: { width: 1600, height: 900, channels: 4, background: { r: 200, g: 10, b: 10, alpha } } }).png().toBuffer();
  const a = await lib.saveAsset(g.id, "key-art/bg.png", Readable.from([png]));
  return { game: (await lib.getGame(g.slug))!, assetId: a.id };
}

describe("motion clips", () => {
  it("prices a clip without sending any kit art", async () => {
    expect(await priceOf({ ...order, assetId: "x" }, api())).toBe(0.93);
    expect(seen.map((r) => r.url)).toEqual(["/estimate/bytedance/seedance-2.6/image-to-video"]);
    expect(JSON.parse(seen[0].body.toString()).image_url).toContain("open.higgsfield.ai");
  });
  it("works out the price when Higgsfield only answers with rates", async () => {
    const at = (resolution: string, seconds = 5) => priceOf({ ...order, model: "bytedance/seedance-2.5/image-to-video", assetId: "x", resolution, seconds }, api());
    rates = "Standard self-serve rates in USD per video second: 480p: $0.1177; 720p: $0.2647; 1080p: $0.6518, 4K: $1.1052. Total price = selected rate × output duration in seconds.";
    expect([await at("480p"), await at("720p"), await at("1080p", 10), await at("4k")]).toEqual([0.59, 1.33, 6.52, 5.53]);
    rates = "Rates in USD per video second: 480p draft: $0.049; 1080p: $0.197.";
    await expect(at("720p")).rejects.toThrow("did not give a price");
    rates = "720p costs $3 a clip.";
    await expect(at("720p")).rejects.toThrow("did not give a price");
  });
  it("sends the picture cropped, starts silent, saves the result and removes it from Higgsfield", async () => {
    const { game, assetId } = await kit();
    const c = await startClip(lib, game, { ...order, assetId, agreedUsd: 0.93 }, api(), env());
    const put = seen.find((r) => r.url === "/put")!;
    expect(put.headers.authorization).toBeUndefined();
    expect(put.headers["x-amz-tagging"]).toBe("retention=temporary");
    expect(await sharp(put.body).metadata()).toMatchObject({ format: "jpeg", width: 720, height: 1280 });
    const [start] = starts(), input = JSON.parse(start.body.toString());
    expect(start.headers).toMatchObject({ authorization: "Key id:secret", "idempotency-key": c.id });
    expect(input).toMatchObject({ image_url: "https://cdn.test/kit.jpg", duration: 5, resolution: "720p", generate_audio: false });
    expect(input.prompt).toContain("Do not add text, numbers, logos, coins, money, prizes");

    expect((await refreshClips(lib, game.id, api()))[0].status).toBe("waiting");
    status = { status: "completed", video: { url: `${base}/video.mp4` } };
    expect((await refreshClips(lib, game.id, api()))[0]).toMatchObject({ status: "ready", bytes: 9 });
    expect(seen.at(-1)).toMatchObject({ method: "DELETE", url: "/requests/d7e6c0f3-6699-4f6c" });
    const parts = []; for await (const p of (await lib.readClip(c.id))!.open()) parts.push(p);
    expect(Buffer.concat(parts).toString()).toBe("the video");
    expect((await lib.getGame(game.slug))!.assets).toHaveLength(1);
  });
  it("sends real kits, unless that is switched off", async () => {
    const { game, assetId } = await kit(false);
    await expect(startClip(lib, game, { ...order, assetId, agreedUsd: 5 }, api(), env({ HIGGSFIELD_KITS: "placeholders" }))).rejects.toThrow("Sending real kits");
    expect(seen).toEqual([]);
    await startClip(lib, game, { ...order, assetId, agreedUsd: 5 }, api(), env());
    expect(starts()).toHaveLength(1);
  });
  it("starts nothing when the price went up, passes the limit, or is missing", async () => {
    const { game, assetId } = await kit();
    const go = (agreedUsd?: number) => startClip(lib, game, { ...order, assetId, agreedUsd }, api(), env());
    await expect(go(0.5)).rejects.toThrow("The price is now $0.93");
    await expect(go()).rejects.toThrow("The price is now");
    usd = "5.01"; await expect(go(9)).rejects.toThrow("over the limit of $5.00");
    usd = "soon"; await expect(go(9)).rejects.toThrow("did not give a price");
    expect(seen.every((r) => r.url.startsWith("/estimate/"))).toBe(true);
  });
  it("repeats a start that got no clear answer with the same key", async () => {
    const { game, assetId } = await kit();
    startCodes = [500, 503];
    await startClip(lib, game, { ...order, assetId, agreedUsd: 1 }, api(), env());
    expect(starts()).toHaveLength(3);
    expect(new Set(starts().map((r) => r.headers["idempotency-key"])).size).toBe(1);
  });
  it("says when the balance is too low, and does not repeat that", async () => {
    const { game, assetId } = await kit();
    startCodes = [403];
    await expect(startClip(lib, game, { ...order, assetId, agreedUsd: 1 }, api(), env())).rejects.toThrow("balance is too low");
    expect(starts()).toHaveLength(1);
    expect((await lib.listClips(game.id))[0]).toMatchObject({ status: "failed", error: expect.stringContaining("balance") });
  });
  it("keeps a clip it could not download yet, and reports one the filter refused", async () => {
    const { game, assetId } = await kit();
    await startClip(lib, game, { ...order, assetId, agreedUsd: 1 }, api(), env());
    status = { status: "completed", video: { url: "http://127.0.0.1:1/gone.mp4" } };
    expect((await refreshClips(lib, game.id, api()))[0].status).toBe("waiting");
    status = { status: "canceled" };
    expect(await api().check("d7e6c0f3-6699-4f6c")).toMatchObject({ state: "failed", why: expect.stringContaining("canceled") });
    status = { status: "nsfw" };
    expect((await refreshClips(lib, game.id, api()))[0]).toMatchObject({ status: "failed", error: expect.stringContaining("not charged") });
  });
  it("refuses cut-out art, and what a model can't make", async () => {
    const { game, assetId } = await kit(true, 0.5);
    await expect(startClip(lib, game, { ...order, assetId, agreedUsd: 1 }, api(), env())).rejects.toThrow("solid background");
    expect(() => parseOrder({ ...order, seconds: 31 })).toThrow("4 to 30 seconds");
    expect(() => parseOrder({ ...order, resolution: "8k" })).toThrow("8k");
    expect(() => parseOrder({ ...order, model: "kling-video/v4.0-flash/image-to-video", move: "loop" })).toThrow("loops");
    expect(() => parseOrder({ ...order, model: "../../requests" })).toThrow("Pick a model");
  });
  it("uses the same picture first and last for a loop, and leaves out settings a model does not have", () => {
    const loop = parseOrder({ ...order, move: "loop", model: "kling-video/v4.5-preview/image-to-video", resolution: "1080p" }).input("u");
    expect(loop).toMatchObject({ image_url: "u", end_image_url: "u" });
    expect(loop).not.toHaveProperty("generate_audio");
  });
  it("needs a key", async () => {
    await expect(priceOf(order, api(settings({})))).rejects.toThrow("not connected");
    await expect(priceOf(order, api(settings({ HF_CREDENTIALS: "only-half" })))).rejects.toThrow("not connected");
  });
  it("names video models that are new on Higgsfield", () => {
    const loc = (s: string) => `<loc>https://open.higgsfield.ai/models/${s}/playground</loc>`;
    expect(newFamilies(loc("bytedance/seedance-2.6/text-to-video") + loc("bytedance/seedance-2.6/flash/text-to-video") + loc("bytedance/seedance-3.0/text-to-video") + loc("recraft/v4.1/text-to-image"))).toEqual(["bytedance/seedance-3.0"]);
  });
});
