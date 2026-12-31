// Clips from creators, for UGC ads. They belong to a partner, never to a game's kit.
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { CREATOR } from "./ad-rules";
import { UserError, type Library } from "./library";
import { probe } from "./probe";

/** How an AI clip was made. `heard` is its speech, written down by a separate model. */
export type Ai = { model: string; prompt: string; script: string; usd: number; heard: string | null };
export type Clip = { id: string; partner: string; name: string; seconds: number; width: number; height: number; state: "waiting" | "ready" | "failed"; ai: Ai | null; error: string | null };
export type Row = Clip & { request_id: string | null; agreed_at: Date; ext: string; mime: string; bytes: number | string };
export const at = (dataDir: string, r: Pick<Row, "id" | "ext">) => path.join(dataDir, "creators", r.id + r.ext);

/** Whoever uploads a clip has to say that the creator is old enough and has agreed. */
export async function saveClip(lib: Library, dataDir: string, o: { partner: string; name: string; agreed: boolean }, body: Readable): Promise<Clip> {
  if (!o.agreed) throw new UserError("Confirm that the creator is 21 or older and has agreed to this use.");
  const name = path.basename(o.name).slice(0, 120), ext = path.extname(name).toLowerCase(), id = randomUUID(), file = at(dataDir, { id, ext });
  if (![".mp4", ".mov", ".m4v", ".webm"].includes(ext)) throw new UserError("Upload an mp4, mov or webm video.");
  await mkdir(path.dirname(file), { recursive: true });
  let bytes = 0;
  try {
    await pipeline(body, async function* (parts: AsyncIterable<Buffer>) { for await (const p of parts) { bytes += p.length; yield p; } }, createWriteStream(`${file}.part`));
    await rename(`${file}.part`, file);
    const info = await probe(file, name);
    if (!info.duration || !info.width || !info.height) throw new UserError("This video could not be read.");
    if (info.duration < CREATOR.min) throw new UserError(`This clip is shorter than ${CREATOR.min} seconds.`);
    const [saved] = await lib.rows<Row>("insert into creator_clips (id, partner, name, ext, mime, bytes, seconds, width, height) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *",
      [id, o.partner, name, ext, info.mime, bytes, info.duration, info.width, info.height]);
    return saved;
  } catch (e) { await Promise.all([file, `${file}.part`].map((f) => rm(f, { force: true }))); throw e; }
}
export const listClips = (lib: Library, partner: string) => lib.rows<Clip>("select id, partner, name, seconds, width, height, state, ai, error from creator_clips where partner = $1 order by agreed_at desc", [partner]);
export async function readClip(lib: Library, dataDir: string, id: string) {
  const [r] = await lib.rows<Row>("select * from creator_clips where id::text = $1 and state = 'ready'", [id]);
  return r ? { ...r, bytes: Number(r.bytes), file: at(dataDir, r), open: (range?: { start: number; end: number }) => createReadStream(at(dataDir, r), range) } : null;
}
/** An AI clip that is still being made stays until it ends, because it is already paid for. */
export async function deleteClip(lib: Library, dataDir: string, id: string) {
  const [r] = await lib.rows<Row>("delete from creator_clips where id = $1 and state <> 'waiting' returning *", [id]);
  if (r) await rm(at(dataDir, r), { force: true });
}
