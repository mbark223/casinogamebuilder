// Makes AI creators on fal: checks the words, shows the price, starts the clip, then saves it and writes down what it says.
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Brand } from "./brand";
import { at, listClips, type Clip, type Row } from "./creators";
import { speechOf } from "./film";
import { Fal, settings, type Input } from "./fal";
import { UserError, type Library } from "./library";
import { AGES, AI_MODELS, buildCreatorPrompt, checkLook, checkScript, MAX_LOOK, MAX_SCRIPT, MOODS, PLACES, type Persona } from "./persona";
import { probe } from "./probe";

export function parsePersona(b: any, brand: Brand) {
  const market = brand.markets.find((m) => m.id === b?.market), model = AI_MODELS.find((m) => m.id === b?.model);
  const age = AGES.find((a) => a === b?.age), place = PLACES.find((p) => p.id === b?.place), mood = MOODS.find((m) => m.id === b?.mood);
  if (!market || !model || !age || !place || !mood) throw new UserError("Pick a market, a model, an age, a place and a manner.");
  const seconds = Number(b.seconds), text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : ""), look = text(b.look), script = text(b.script);
  if (!Number.isInteger(seconds) || seconds < model.seconds.min || seconds > model.seconds.max) throw new UserError(`${model.name} clips can be ${model.seconds.min} to ${model.seconds.max} seconds here.`);
  if (look.length > MAX_LOOK || script.length > MAX_SCRIPT) throw new UserError("That is too long.");
  const problems = [...checkLook(look), ...checkScript(script, seconds, market.offer === "never" ? market.name : null)];
  if (problems.length) throw new UserError(problems.join(" "));
  const persona: Persona = { look, age, place: place.id, mood: mood.id, script, seconds, model: model.id }, prompt = buildCreatorPrompt(persona);
  const input: Input = model.maker === "seedance" ? { prompt, duration: String(seconds), resolution: model.resolution, aspect_ratio: "9:16", generate_audio: true }
    : { prompt, duration: seconds, resolution: model.resolution, aspect_ratio: "9:16", generate_audio: true, prompt_expansion_mode: "disabled" };
  return { persona, model, prompt, input };
}

/** Includes a cent for writing down what the clip says. */
async function price(o: ReturnType<typeof parsePersona>, fal: Fal): Promise<{ usd: number; about: boolean }> {
  try { return { usd: (Math.round((await fal.price(o.model.id, o.input, "9:16")) * 100) + 1) / 100, about: false }; } catch (e) {
    if (!o.model.rate || !(e instanceof UserError)) throw e;
    // These clips can run 0.7 seconds over, and the extra is billed.
    return { usd: (Math.ceil(o.model.rate * (o.persona.seconds + 0.7) * 100 - 1e-6) + 1) / 100, about: true };
  }
}
export function priceCreator(body: unknown, brand: Brand, fal = new Fal(), s = settings()) {
  const o = parsePersona(body, brand);
  if (!s.key) throw new UserError("fal is not connected yet.");
  return price(o, fal);
}

export async function startCreator(lib: Library, brand: Brand, body: any, fal = new Fal(), s = settings()): Promise<{ id: string }> {
  const o = parsePersona(body, brand);
  if (!s.key) throw new UserError("fal is not connected yet.");
  const { usd } = await price(o, fal);
  if (usd > s.maxUsd) throw new UserError(`This clip costs $${usd.toFixed(2)}, over the limit of $${s.maxUsd.toFixed(2)} a clip.`);
  if (!(typeof body.agreedUsd === "number" && usd <= body.agreedUsd + 0.005)) throw new UserError(`The price is now $${usd.toFixed(2)}. Check it and start again.`);
  const id = randomUUID(), name = `AI, ${o.persona.age}: ${o.persona.script.slice(0, 60)}`;
  await lib.rows("insert into creator_clips (id, partner, name, ext, mime, bytes, seconds, width, height, state, ai) values ($1,$2,$3,'.mp4','video/mp4',0,$4,0,0,'waiting',$5::jsonb)",
    [id, brand.slug, name, o.persona.seconds, JSON.stringify({ model: o.model.name, prompt: o.prompt, script: o.persona.script, usd, heard: null })]);
  try { await lib.rows("update creator_clips set request_id = $2 where id = $1", [id, await fal.start(o.model.id, o.input)]); }
  catch (e) { await fail(lib, id, e instanceof UserError ? e.message : "The clip could not be started."); throw e; }
  return { id };
}
const fail = (lib: Library, id: string, why: string) => lib.rows("update creator_clips set state = 'failed', error = $2 where id = $1", [id, why]);

const checking = new Set<string>();
/** Asks fal about unfinished clips, and saves the finished ones here, since fal deletes them after 7 days. */
export async function refreshCreators(lib: Library, dataDir: string, partner: string, fal = new Fal()): Promise<Clip[]> {
  const waiting = await lib.rows<Row>("select * from creator_clips where partner = $1 and state = 'waiting'", [partner]);
  await Promise.all(waiting.filter((c) => !checking.has(c.id)).map(async (c) => {
    if (!c.request_id) {
      if (Date.now() - new Date(c.agreed_at).getTime() > 15 * 60_000) await fail(lib, c.id, "The app stopped while starting this clip. Look at fal.ai/dashboard to see if it was made.");
      return;
    }
    checking.add(c.id);
    const file = at(dataDir, c);
    try {
      const p = await fal.check(c.request_id);
      if (p.state === "failed") return void (await fail(lib, c.id, p.why));
      if (p.state !== "done") return;
      const res = await fetch(p.url, { signal: AbortSignal.timeout(300_000) });
      if (!res.ok || !res.body) throw new Error(`download ${res.status}`);
      await mkdir(path.dirname(file), { recursive: true });
      await pipeline(Readable.fromWeb(res.body as any), createWriteStream(`${file}.part`));
      await rename(`${file}.part`, file);
      const info = await probe(file, "clip.mp4");
      if (!info.duration || !info.width || !info.height) return void (await fail(lib, c.id, "fal's video could not be read."));
      // Without the words, the clip is still kept: it is paid for, and the ad then asks someone to listen to it.
      const speech = await speechOf(file).catch(() => null), heard = speech ? await fal.listen(speech).catch(() => null) : null;
      await lib.rows("update creator_clips set state = 'ready', seconds = $2, width = $3, height = $4, bytes = $5, ai = ai || $6::jsonb where id = $1", [c.id, info.duration, info.width, info.height, (await stat(file)).size, JSON.stringify({ heard })]);
    } catch (e) { console.error(`Creator ${c.id} is not saved yet, will try again:`, e); await rm(`${file}.part`, { force: true }); } finally { checking.delete(c.id); }
  }));
  return listClips(lib, partner);
}
