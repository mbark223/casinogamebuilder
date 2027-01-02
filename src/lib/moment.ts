// Finds the stretch of a gameplay recording that suits an ad best, by looking at the pictures. Nothing leaves this computer.
// On screen, a slot game holds its frame still while the reels move inside it. Title cards, fades and trailers' end cards don't.
import { spawn } from "node:child_process";
import { ffmpeg } from "./ffmpeg";
import { UserError, type Library } from "./library";

/** Frames are read small, in gray, eight to a second, and judged in half-second steps. */
const SIDE = 64, RATE = 8, STEP = 0.5, PER = RATE * STEP, CELL = 8, ACROSS = SIDE / CELL, CELLS = ACROSS * ACROSS;
/** Long recordings repeat themselves, so this much is enough. */
export const LOOK_AT = 180;

export type Step = { /** Share of the picture that holds still, and that moves. */ still: number; moves: number; /** How much there is to see, 0 to 255. */ detail: number; /** The biggest jump between two frames. */ jump: number; look: Float32Array };

/** Reads the recording into steps of half a second. */
export function readSteps(file: string, seconds = LOOK_AT): Promise<Step[]> {
  return new Promise((ok, no) => {
    const p = spawn(ffmpeg(), ["-hide_banner", "-nostdin", "-v", "error", "-skip_loop_filter", "all", "-t", String(seconds), "-i", file, "-an", "-sn", "-vf", `fps=${RATE},scale=${SIDE}:${SIDE}:flags=area,format=gray`, "-f", "rawvideo", "pipe:1"], { stdio: ["ignore", "pipe", "pipe"], timeout: 180_000 });
    const size = SIDE * SIDE, steps: Step[] = [];
    let held: Buffer = Buffer.alloc(0), last: Buffer | null = null, group: Buffer[] = [], log = "";
    p.stderr.on("data", (d) => { log = (log + d).slice(-500); });
    p.stdout.on("data", (d: Buffer) => {
      held = Buffer.concat([held, d]);
      while (held.length >= size) {
        group.push(Buffer.from(held.subarray(0, size))); held = held.subarray(size);
        if (group.length === PER) { steps.push(measure(group, last)); last = group[PER - 1]; group = []; }
      }
    });
    p.on("error", no);
    p.on("close", () => (steps.length ? ok(steps) : no(new Error(`The recording could not be looked at: ${log}`))));
  });
}

function measure(frames: Buffer[], before: Buffer | null): Step {
  const cells = new Float64Array(CELLS), look = new Float32Array(CELLS * 4);
  let jump = 0, detail = 0, pairs = 0, prev = before;
  for (const f of frames) {
    if (prev) {
      let all = 0;
      for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) { const d = Math.abs(f[y * SIDE + x] - prev[y * SIDE + x]); all += d; cells[((y / CELL) | 0) * ACROSS + ((x / CELL) | 0)] += d; }
      jump = Math.max(jump, all / (SIDE * SIDE)); pairs++;
    }
    prev = f;
  }
  const mid = frames[PER >> 1];
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const v = mid[y * SIDE + x];
    look[((y / 4) | 0) * ACROSS * 2 + ((x / 4) | 0)] += v / 16;
    if (x && y) detail += Math.abs(v - mid[y * SIDE + x - 1]) + Math.abs(v - mid[(y - 1) * SIDE + x]);
  }
  const each = [...cells].map((c) => c / (Math.max(1, pairs) * CELL * CELL));
  return { still: each.filter((c) => c < 2).length / CELLS, moves: each.filter((c) => c > 6).length / CELLS, detail: detail / (2 * (SIDE - 1) ** 2), jump, look };
}

const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const GRID = SIDE / 4;
/** The outer part of a picture: a game's own frame, which stays the same while the reels spin and while a win is shown. */
const rim = (look: Float32Array) => look.filter((_, i) => { const x = i % GRID, y = (i / GRID) | 0; return x < 3 || y < 3 || x >= GRID - 3 || y >= GRID - 3; });
function alike(a: Float32Array, b: Float32Array) {
  let ma = 0, mb = 0, ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; }
  ma /= a.length; mb /= b.length;
  for (let i = 0; i < a.length; i++) { const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; }
  return aa < 1 || bb < 1 ? 0 : ab / Math.sqrt(aa * bb);
}
const CUT = 28;

/** How much each step looks like play, 0 to 1. */
export function playfulness(steps: Step[]): number[] {
  const usual = [...steps.map((s) => s.detail)].sort((a, b) => a - b)[Math.floor(steps.length * 0.75)] || 1;
  // A game comes back to the same screen again and again. A title card is seen once, for a moment.
  const enough = Math.min(24, Math.max(6, steps.length * 0.25));
  const rims = steps.map((s) => rim(s.look)), ends = [rims.slice(0, 4), rims.slice(-4)];
  return steps.map((s, i) => {
    const times = rims.filter((o) => alike(rims[i], o) > 0.85).length;
    // Trailers open and close on the same card. In a plain recording the ends are the game itself, which then fills most of it.
    const card = times < steps.length * 0.35 && ends.every((end) => end.some((e) => alike(rims[i], e) > 0.85));
    const seen = Math.min(1, times / enough) * (card ? 0.2 : 1);
    const full = Math.min(1, Math.max(0, (s.detail / usual - 0.5) / 0.35));
    const framed = Math.min(1, s.still / 0.3), lively = Math.min(1, s.moves / 0.25);
    return seen * full * (0.45 + 0.25 * framed + 0.3 * lively * framed);
  });
}

/** The best place to start, in seconds, for an ad that shows `length` seconds of the recording. */
export function bestStart(steps: Step[], length: number, duration = steps.length * STEP): number {
  const rims = steps.map((s) => rim(s.look)), play = playfulness(steps), n = Math.max(1, Math.ceil(length / STEP)), last = Math.max(0, Math.floor((duration - length) / STEP + 1e-6));
  let best = 0, top = -Infinity;
  for (let i = 0; i <= Math.min(last, Math.max(0, steps.length - n)); i++) {
    const part = steps.slice(i, i + n), q = play.slice(i, i + n), moves = part.map((x) => Math.min(0.6, x.moves)), usual = mean(moves), pace = Math.sqrt(mean(moves.map((m) => (m - usual) ** 2)));
    const same = part.map((_, k) => alike(rims[i], rims[i + k]) > 0.8), away = same.filter((x) => !x).length / part.length;
    const change = mean(part.slice(4).map((s, k) => (same[k + 4] && same[k] ? 1 - alike(s.look, part[k].look) : 0)));
    // The opening matters most: the ad's layout is drawn around its first frame, so it can't be a flash or a wipe either. Each cut costs, and so does any stretch that isn't play.
    // Leaving the game's own screen costs as well.
    // Spins that start and stop change the pace. A win counting up for ten seconds doesn't.
    const score = mean(q) + mean(q.slice(0, 4)) + 0.9 * Math.min(...q) - 0.12 * part.slice(1).filter((s) => s.jump > CUT).length + mean(q) * (2 * Math.min(0.2, pace) + 2 * Math.min(0.25, change)) - 0.6 * away - 0.3 * Math.min(1, part[0].jump / 20) - 0.4 * (1 - alike(part[0].look, part[Math.min(2, part.length - 1)].look));
    if (score > top + 1e-9) { top = score; best = i; }
  }
  return best * STEP;
}

/** Raise this when the rules above change, so that earlier picks are made again. */
const RULES = 2;
const holder = globalThis as unknown as { moments?: { last: Promise<unknown>; steps: Map<string, Promise<Step[]>> } };

/** The same for a recording in the library. Picks are kept, and recordings are read one at a time, since that is heavy work. */
export async function momentIn(lib: Library, assetId: string, length: number): Promise<number> {
  const seconds = Math.ceil(length / STEP) * STEP, found = await lib.readAsset(assetId), a = found?.asset;
  if (!found || !a || a.category !== "recordings" || a.kind !== "video" || a.problem || !a.duration) throw new UserError("Pick a gameplay recording.");
  if (!(length > 0 && length <= a.duration)) throw new UserError("This recording is too short for the ad.");
  const [kept] = await lib.rows<{ start: number }>("select start from best_moments where asset_id = $1 and seconds = $2 and rules = $3", [assetId, seconds, RULES]);
  if (!kept) {
    const all = (holder.moments ??= { last: Promise.resolve(), steps: new Map() });
    let reading = all.steps.get(assetId);
    if (!reading) {
      reading = all.last.then(async () => readSteps(await found.local()));
      all.last = reading.catch(() => {});
      all.steps.set(assetId, reading);
      reading.catch(() => all.steps.delete(assetId));
      if (all.steps.size > 8) all.steps.delete(all.steps.keys().next().value!);
    }
    const start = bestStart(await reading, length, a.duration);
    await lib.rows("insert into best_moments (asset_id, seconds, start, rules) values ($1,$2,$3,$4) on conflict do nothing", [assetId, seconds, start, RULES]);
    return Math.min(start, a.duration - length);
  }
  return Math.min(kept.start, a.duration - length);
}
