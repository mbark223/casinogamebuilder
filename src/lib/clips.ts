// Motion clips: made from one kit picture, kept apart from the kit, and never counted as a gameplay recording.
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import sharp from "sharp";
import { Higgsfield, inputFor, settings } from "./higgsfield";
import { UserError, type Asset, type Clip, type Game, type Library } from "./library";
import { buildPrompt, MODELS, MOVES, SHAPES, type MoveId } from "./motion";

export type Order = { assetId: string; model: string; move: MoveId; shape: string; seconds: number; resolution: string; direction: string };
/** Prices do not depend on the picture, so a price check sends this public one and no kit art. */
const STAND_IN = "https://open.higgsfield.ai/social/open-higgsfield.webp";
const LONG_SIDE: Record<string, number> = { "4k": 3840, "1080p": 1920, "720p": 1280, "480p": 854 };

export const canAnimate = (a: Asset) => a.category === "key-art" && a.kind === "image" && a.transparent === false && Math.min(a.width ?? 0, a.height ?? 0) >= 300;

export function parseOrder(b: any) {
  const model = MODELS.find((m) => m.id === b?.model), move = MOVES.find((m) => m.id === b?.move), shape = SHAPES.find((s) => s.id === b?.shape);
  if (!model || !move || !shape) throw new UserError("Pick a model, a movement and a shape.");
  const seconds = Number(b.seconds), direction = typeof b.direction === "string" ? b.direction.trim() : "";
  if (!Number.isInteger(seconds) || seconds < model.seconds.min || seconds > model.seconds.max) throw new UserError(`${model.name} makes clips of ${model.seconds.min} to ${model.seconds.max} seconds.`);
  if (!model.resolutions.includes(b.resolution)) throw new UserError(`${model.name} can't make ${String(b.resolution)} clips.`);
  if (direction.length > 500) throw new UserError("Keep the extra direction under 500 characters.");
  const loop = move.id === "loop";
  if (loop && !canLoop(model.id)) throw new UserError(`${model.name} can't make loops. Pick another model.`);
  const resolution: string = b.resolution;
  return { model, shape, loop, resolution, seconds, assetId: String(b.assetId), input: (url: string) => inputFor(model, buildPrompt(move.id, direction), seconds, resolution, url, loop), prompt: buildPrompt(move.id, direction) };
}
/** Kling 4.0 Flash takes no last frame. */
export const canLoop = (id: string) => id !== "kling-video/v4.0-flash/image-to-video";

export async function priceOf(body: unknown, hf = new Higgsfield()) {
  const o = parseOrder(body);
  return hf.price(o.model.id, o.input(STAND_IN));
}

export async function startClip(lib: Library, game: Game, body: any, hf = new Higgsfield(), s = settings()): Promise<Clip> {
  const o = parseOrder(body), asset = game.assets.find((a) => a.id === o.assetId);
  if (!asset || !canAnimate(asset)) throw new UserError("Pick a key art picture with a solid background from this kit.");
  if (!game.placeholder && !s.realKits) throw new UserError("Real kits can't be sent to Higgsfield yet. That needs a decision first.");
  // The price is checked again here, so nobody pays more than the price they saw.
  const usd = await hf.price(o.model.id, o.input(STAND_IN));
  if (usd > s.maxUsd) throw new UserError(`This clip costs $${usd.toFixed(2)}, over the limit of $${s.maxUsd.toFixed(2)} a clip.`);
  if (!(typeof body.agreedUsd === "number" && usd <= body.agreedUsd + 0.005)) throw new UserError(`The price is now $${usd.toFixed(2)}. Check it and start again.`);

  const chunks: Buffer[] = [];
  for await (const c of (await lib.readAsset(asset.id))!.open()) chunks.push(c as Buffer);
  const long = LONG_SIDE[o.resolution], r = o.shape.ratio;
  const [width, height] = r >= 1 ? [long, Math.round(long / r)] : [Math.round(long * r), long];
  const jpeg = await sharp(Buffer.concat(chunks)).rotate().resize(width, height, { fit: "cover" }).jpeg({ quality: 95, chromaSubsampling: "4:4:4" }).toBuffer();

  const clip = await lib.addClip({ id: randomUUID(), gameId: game.id, source: asset.path, model: o.model.name, prompt: o.prompt, shape: o.shape.id, seconds: o.seconds, resolution: o.resolution, usd });
  try {
    const requestId = await hf.start(o.model.id, o.input(await hf.upload(jpeg)), clip.id);
    return await lib.updateClip(clip.id, { requestId });
  } catch (e) {
    await lib.updateClip(clip.id, { status: "failed", error: e instanceof UserError ? e.message : "The clip could not be started." });
    throw e;
  }
}

const checking = new Set<string>();
/** Asks Higgsfield about unfinished clips and saves the finished ones here, since Higgsfield deletes them after 7 days. */
export async function refreshClips(lib: Library, gameId: string, hf = new Higgsfield()): Promise<Clip[]> {
  const waiting = (await lib.listClips(gameId)).filter((c) => c.status === "waiting");
  // The app stopped between saving the clip and hearing back from Higgsfield.
  for (const c of waiting) if (!c.requestId && Date.now() - Date.parse(c.createdAt) > 15 * 60_000) await lib.updateClip(c.id, { status: "failed", error: "The app stopped while starting this clip. Look at open.higgsfield.ai to see if it was made." });
  await Promise.all(waiting.filter((c) => c.requestId && !checking.has(c.id)).map(async (c) => {
    checking.add(c.id);
    try {
      const p = await hf.check(c.requestId!);
      if (p.state === "failed") await lib.updateClip(c.id, { status: "failed", error: p.why });
      if (p.state === "done") {
        const res = await fetch(p.url, { signal: AbortSignal.timeout(300_000) });
        if (!res.ok || !res.body) throw new Error(`download ${res.status}`);
        await lib.saveClip(c.id, Readable.fromWeb(res.body as any));
        await hf.forget(c.requestId!);
      }
    } catch (e) { console.error(`Clip ${c.id} is not saved yet, will try again:`, e); } finally { checking.delete(c.id); }
  }));
  return lib.listClips(gameId);
}
