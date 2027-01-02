import { createServer, type Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parseOrder, priceOf, refreshClips, startClip } from "@/lib/clips";
import { Fal, settings } from "@/lib/fal";
import { openLibrary, type Game, type Library } from "@/lib/library";
import { newModels } from "@/lib/motion";

type Seen = { method: string; url: string; headers: Record<string, any>; body: Buffer };
let dir: string, lib: Library, server: Server, base: string, seen: Seen[], quote: any, status: any, result: [number, any], startCodes: number[];
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "clips-"));
  lib = await openLibrary(path.join(dir, "data"));
  server = createServer(async (req, res) => {
    const parts: Buffer[] = []; for await (const c of req) parts.push(c as Buffer);
    seen.push({ method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(parts) });
    const send = (code: number, o: unknown) => res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(o));
    if (req.url!.startsWith("/v1/models/pricing/estimate")) return send(200, quote);
    if (req.url!.startsWith("/storage/upload/initiate")) return send(200, { file_url: "https://cdn.test/kit.jpg", upload_url: `${base}/put` });
    if (req.url === "/put") return res.writeHead(200).end();
    if (req.url === "/video.mp4") return res.writeHead(200).end("the video");
    if (req.url!.endsWith("/status")) return send(200, status);
    if (req.method === "GET") return send(...result);
    const code = startCodes.shift() ?? 200;
    return send(code, code === 200 ? { status: "IN_QUEUE", request_id: "d7e6c0f3-6699-4f6c" } : { detail: "no" });
  }).listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.close(); await lib.close(); await rm(dir, { recursive: true, force: true }); });
beforeEach(() => { seen = []; quote = { status: "complete", cost_total: "0.921000000" }; status = { status: "IN_PROGRESS" }; result = [200, { video: { url: `${base}/video.mp4` } }]; startCodes = []; });

const env = (more = {}) => settings({ FAL_KEY: "id:secret", FAL_TEST_URL: base, ...more });
const api = (s = env()) => new Fal(s, async () => {});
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
  it("prices a clip on this account, without sending any kit art", async () => {
    expect(await priceOf({ ...order, assetId: "x" }, api())).toBe(0.93);
    expect(seen.map((r) => r.url)).toEqual(["/v1/models/pricing/estimate?expand=account_pricing"]);
    expect(JSON.parse(seen[0].body.toString())).toEqual({ items: [{ endpoint_id: "bytedance/seedance-2.6/text-to-video", input: { prompt: "x", aspect_ratio: "9:16", duration: "5", resolution: "720p" } }] });
  });
  it("sends the picture cropped, starts silent and saves the result", async () => {
    const { game, assetId } = await kit();
    const c = await startClip(lib, game, { ...order, assetId, agreedUsd: 0.93 }, api(), env());
    const put = seen.find((r) => r.url === "/put")!;
    expect(put.headers.authorization).toBeUndefined();
    expect(seen.find((r) => r.url.startsWith("/storage"))!.headers["x-fal-object-lifecycle"]).toBe('{"expiration_duration_seconds":86400}');
    expect(await sharp(put.body).metadata()).toMatchObject({ format: "jpeg", width: 720, height: 1280 });
    const [start] = starts(), input = JSON.parse(start.body.toString());
    expect(start.headers).toMatchObject({ authorization: "Key id:secret", "x-fal-object-lifecycle-preference": '{"expiration_duration_seconds":604800}' });
    expect(input).toMatchObject({ image_url: "https://cdn.test/kit.jpg", duration: "5", resolution: "720p", generate_audio: false });
    expect(input.prompt).toContain("Do not add text, numbers, logos, coins, money, prizes");

    expect((await refreshClips(lib, game.id, api()))[0].status).toBe("waiting");
    status = { status: "COMPLETED" };
    expect((await refreshClips(lib, game.id, api()))[0]).toMatchObject({ status: "ready", bytes: 9 });
    expect(seen.filter((r) => r.method === "GET").map((r) => r.url)).toContain("/bytedance/seedance-2.6/requests/d7e6c0f3-6699-4f6c");
    const parts = []; for await (const p of (await lib.readClip(c.id))!.open()) parts.push(p);
    expect(Buffer.concat(parts).toString()).toBe("the video");
    expect((await lib.getGame(game.slug))!.assets).toHaveLength(1);
  });
  it("sends real kits, unless that is switched off", async () => {
    const { game, assetId } = await kit(false);
    await expect(startClip(lib, game, { ...order, assetId, agreedUsd: 5 }, api(), env({ FAL_KITS: "placeholders" }))).rejects.toThrow("Sending real kits");
    expect(seen).toEqual([]);
    await startClip(lib, game, { ...order, assetId, agreedUsd: 5 }, api(), env());
    expect(starts()).toHaveLength(1);
  });
  it("starts nothing when the price went up, passes the limit, or is missing", async () => {
    const { game, assetId } = await kit();
    const go = (agreedUsd?: number) => startClip(lib, game, { ...order, assetId, agreedUsd }, api(), env());
    await expect(go(0.5)).rejects.toThrow("The price is now $0.93");
    await expect(go()).rejects.toThrow("The price is now");
    quote.cost_total = "5.01"; await expect(go(9)).rejects.toThrow("over the spending limit for one clip");
    quote.status = "partial"; await expect(go(9)).rejects.toThrow("did not give a price");
    quote = { status: "complete", cost_total: null }; await expect(go(9)).rejects.toThrow("did not give a price");
    expect(seen.every((r) => r.url.startsWith("/v1/models/pricing/"))).toBe(true);
  });
  it("never repeats a start, since that could bill twice", async () => {
    const { game, assetId } = await kit();
    startCodes = [500];
    await expect(startClip(lib, game, { ...order, assetId, agreedUsd: 1 }, api(), env())).rejects.toThrow("may still have started");
    expect(starts()).toHaveLength(1);
  });
  it("says when the balance may be used up", async () => {
    const { game, assetId } = await kit();
    startCodes = [403];
    await expect(startClip(lib, game, { ...order, assetId, agreedUsd: 1 }, api(), env())).rejects.toThrow("balance may be used up");
    expect(starts()).toHaveLength(1);
    expect((await lib.listClips(game.id))[0]).toMatchObject({ status: "failed", error: expect.stringContaining("balance") });
  });
  it("keeps a clip it could not fetch yet, and reports one that failed", async () => {
    const { game, assetId } = await kit(), now = async () => (await refreshClips(lib, game.id, api()))[0];
    await startClip(lib, game, { ...order, assetId, agreedUsd: 1 }, api(), env());
    status = { status: "COMPLETED" };
    result = [200, { video: { url: "http://127.0.0.1:1/gone.mp4" } }]; expect((await now()).status).toBe("waiting");
    result = [503, null]; expect((await now()).status).toBe("waiting");
    const check = () => api().check("bytedance/seedance-2.6/requests/d7e6c0f3-6699-4f6c");
    result = [499, { detail: "canceled" }]; expect(await check()).toMatchObject({ state: "failed", why: expect.stringContaining("canceled") });
    status.error = "runner failed"; result = [500, { detail: "x" }]; expect(await check()).toMatchObject({ state: "failed" });
    result = [422, { detail: [{ type: "content_policy_violation" }] }];
    expect(await now()).toMatchObject({ status: "failed", error: expect.stringContaining("content filter") });
  });
  it("refuses cut-out art, and what a model can't make", async () => {
    const { game, assetId } = await kit(true, 0.5);
    await expect(startClip(lib, game, { ...order, assetId, agreedUsd: 1 }, api(), env())).rejects.toThrow("solid background");
    expect(() => parseOrder({ ...order, seconds: 31 })).toThrow("4 to 30 seconds");
    expect(() => parseOrder({ ...order, resolution: "8k" })).toThrow("8k");
    expect(() => parseOrder({ ...order, model: "kling/v4/flash/image-to-video", move: "loop" })).toThrow("loops");
    expect(() => parseOrder({ ...order, model: "../../requests" })).toThrow("Pick a model");
  });
  it("uses the same picture first and last for a loop, in the words each model uses", () => {
    const loop = parseOrder({ ...order, move: "loop", model: "kling/v4.5-preview/image-to-video", resolution: "1080p" }).input("u");
    expect(loop).toMatchObject({ start_image_url: "u", end_image_url: "u", duration: 5 });
    expect(loop).not.toHaveProperty("generate_audio");
    expect(parseOrder({ ...order, move: "loop" }).input("u")).toMatchObject({ image_url: "u", end_image_url: "u", duration: "5" });
  });
  it("needs a key", async () => {
    await expect(priceOf(order, api(settings({})))).rejects.toThrow("not connected");
  });
  it("names picture-to-video models that are new on fal", () => {
    const m = (endpoint_id: string, date: string) => ({ endpoint_id, metadata: { display_name: endpoint_id.split("/")[1], date } });
    expect(newModels({ models: [m("a/new/image-to-video", "2027-01-04T09:00:00Z"), m("a/old/image-to-video", "2026-12-18T02:14:17Z"), m("a/other/reference-to-video", "2027-01-04T09:00:00Z")] })).toEqual(["new"]);
    expect(newModels(null)).toEqual([]);
  });
});
