// Turns a finished static's layers, a real gameplay recording and, for UGC, a creator's clip into a video.
// Every frame is drawn here, and the disclaimer band is drawn last on every one of them.
import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { createCanvas, ImageData, type Canvas, type SKRSContext2D } from "@napi-rs/canvas";
import installed from "@ffmpeg-installer/ffmpeg";
import { CUT_IN, END_CARD, FILMS, type Structure } from "./ad-rules";
import { fillPanel, type Art, type Box, type Layers } from "./compose";

export const FPS = 30;
const binary = () => process.env.FFMPEG_PATH || path.resolve(/* turbopackIgnore: true */ installed.path);

function run(args: string[], take?: (chunk: Buffer) => void): Promise<string> {
  return new Promise((ok, no) => {
    const p = spawn(binary(), ["-hide_banner", "-nostdin", ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    p.stderr.on("data", (d) => { log = (log + d).slice(-20000); });
    p.stdout.on("data", (d) => take?.(d));
    p.on("error", no);
    p.on("close", (code) => (code ? no(new Error(`ffmpeg stopped: ${log.slice(-600)}`)) : ok(log)));
  });
}
/** ffmpeg prints what is in a file and then complains that it was given nothing to do. */
export const hasSound = (file: string) => run(["-i", file]).then(() => false, (e) => /Stream #.*Audio:/.test(String(e)));
/** The sound of a video as a small mp3, or null if it has none. */
export async function speechOf(file: string): Promise<Buffer | null> {
  if (!(await hasSound(file))) return null;
  const parts: Buffer[] = [];
  await run(["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "96k", "-f", "mp3", "pipe:1"], (d) => parts.push(d));
  return Buffer.concat(parts);
}
export async function still(file: string, at: number, width = 1280): Promise<Buffer> {
  const parts: Buffer[] = [];
  await run(["-v", "error", "-ss", String(at), "-i", file, "-frames:v", "1", "-vf", `scale='min(${width},iw)':-2`, "-f", "image2pipe", "-c:v", "png", "pipe:1"], (d) => parts.push(d));
  if (!parts.length) throw new Error("There is no picture at that point in the video.");
  return Buffer.concat(parts);
}

/** Reads a stretch of video one frame at a time, cut to fill the given size. Holds the last frame if the file ends early. */
class Frames {
  readonly canvas: Canvas;
  private p; private parts: AsyncIterator<Buffer>; private held: Buffer = Buffer.alloc(0); private done = false; private seen = -1; private size: number;
  constructor(file: string, start: number, seconds: number, private w: number, private h: number, top = false) {
    this.size = w * h * 4;
    this.canvas = createCanvas(w, h);
    this.p = spawn(binary(), ["-hide_banner", "-nostdin", "-v", "error", "-ss", String(start), "-t", String(seconds), "-i", file, "-an",
      "-vf", `fps=${FPS},scale=${w}:${h}:force_original_aspect_ratio=increase:flags=bicubic,crop=${w}:${h}:(iw-ow)/2:${top ? "(ih-oh)/3" : "(ih-oh)/2"}`, "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"], { stdio: ["ignore", "pipe", "ignore"] });
    this.p.on("error", () => { this.done = true; });
    this.parts = this.p.stdout[Symbol.asyncIterator]() as AsyncIterator<Buffer>;
  }
  async to(frame: number) {
    while (this.seen < frame && !this.done) {
      const got: Buffer[] = [this.held];
      let n = this.held.length;
      while (n < this.size) {
        const { value, done } = await this.parts.next();
        if (done) { this.done = true; break; }
        got.push(value); n += value.length;
      }
      if (n < this.size) break;
      const all = Buffer.concat(got);
      this.held = all.subarray(this.size);
      this.seen++;
      if (this.seen === frame || this.seen === 0) this.canvas.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(all.buffer, all.byteOffset, this.size), this.w, this.h), 0, 0);
    }
    return this.canvas;
  }
  get empty() { return this.seen < 0; }
  stop() { this.p.kill("SIGKILL"); }
}

/** How much of the width the game takes while it is cut into a creator's clip. */
const SPLIT = 0.46;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** 0 before `from`, 1 after `to`, easing in between. */
const ease = (t: number, from: number, to: number) => { const x = clamp((t - from) / (to - from)); return x * x * (3 - 2 * x); };
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const mixBox = (a: Box, b: Box, k: number): Box => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), w: mix(a.w, b.w, k), h: mix(a.h, b.h, k) });
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
/** Draws the part of a layer inside `from` so that it lands on `to`, keeping whatever hangs over the edges. */
function move(c: SKRSContext2D, layer: Canvas, from: Box, to: Box, alpha = 1) {
  if (alpha <= 0) return;
  const k = to.w / from.w;
  c.save();
  c.globalAlpha = alpha;
  c.translate(to.x, to.y); c.scale(k, k); c.translate(-from.x, -from.y);
  c.drawImage(layer, 0, 0);
  c.restore();
}
const within = (a: { w: number; h: number }, b: Box): Box => { const k = Math.min(b.w / a.w, b.h / a.h); return { x: b.x + (b.w - a.w * k) / 2, y: b.y + (b.h - a.h * k) / 2, w: a.w * k, h: a.h * k }; };

export type FilmJob = {
  layers: Layers; brandLogo: Art; background: Art; out: string;
  recording: { file: string; start: number };
  structure: Structure; sound: boolean;
  /** UGC: the creator's clip runs first, with the game cut in, then the end card. */
  creator?: { file: string; start: number; seconds: number; hook: Canvas | null; /** On screen for as long as the creator is. */ label: Canvas | null };
  progress?: (done: number) => void;
};
export const lengthOf = (j: { structure: Structure; creator?: { seconds: number } }) => (j.creator ? j.creator.seconds + END_CARD : FILMS[j.structure].seconds);

export async function makeFilm(j: FilmJob): Promise<{ seconds: number }> {
  const { layers: l, creator } = j, W = l.width, H = l.height, top = l.bandTop, phone = l.phone;
  if (!phone) throw new Error("A video needs the game on a phone.");
  const seconds = lengthOf(j), total = Math.round(seconds * FPS), canvas = createCanvas(W, H), c = canvas.getContext("2d");
  c.imageSmoothingQuality = "high";

  // Where the phone is at its largest, so the recording is read sharp enough for it.
  const area: Box = { x: W * 0.03, y: 0, w: W * 0.94, h: 0 };
  const pTop = l.panel ? l.panel.y + l.panel.h : 0;
  const big = creator ? within(phone, { x: W * (1 - SPLIT) + W * 0.035, y: top * 0.32, w: W * (SPLIT - 0.07), h: top * 0.62 })
    : j.structure === "panel" ? within(phone, { ...area, y: pTop + 24, h: top - pTop - 48 })
    : within(phone, { ...area, y: top * 0.2, h: top * 0.52 });
  const most = Math.max(1, big.w / phone.w);
  const playFrom = creator ? creator.seconds * CUT_IN : FILMS[j.structure].play;
  const inner = { w: phone.w - 2 * phone.edge, h: phone.h - 2 * phone.edge };
  const game = new Frames(j.recording.file, j.recording.start, seconds - playFrom, even(inner.w * most), even(inner.h * most));
  const person = creator ? new Frames(creator.file, creator.start, creator.seconds, W, even(top), true) : null;

  const withSound = creator ? creator : j.sound ? { file: j.recording.file, start: j.recording.start, seconds: seconds - playFrom } : null;
  const audible = withSound ? await hasSound(withSound.file) : false, delay = creator ? 0 : Math.round(playFrom * 1000), len = withSound ? Math.min(withSound.seconds, seconds) : 0;
  const enc = spawn(binary(), ["-hide_banner", "-nostats", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(FPS), "-i", "pipe:0",
    ...(audible ? ["-ss", String(withSound!.start), "-t", String(len), "-i", withSound!.file,
      "-filter_complex", `[1:a]aresample=48000,afade=t=in:d=0.2,afade=t=out:st=${Math.max(0, len - 0.6)}:d=0.6,adelay=${delay}|${delay},apad[a]`, "-map", "0:v", "-map", "[a]", "-c:a", "aac", "-b:a", "160k", "-ac", "2"] : ["-map", "0:v"]),
    "-t", String(seconds), "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", j.out], { stdio: ["pipe", "ignore", "pipe"] });
  let log = "", ended: number | null = null;
  enc.stderr.on("data", (d) => { log = (log + d).slice(-4000); });
  enc.stdin.on("error", () => {});
  const closed = new Promise<void>((ok) => { enc.on("error", (e) => { log += e.message; ended = 1; ok(); }); enc.on("close", (code) => { ended = code ?? 1; ok(); }); });

  // The recording, drawn into the phone wherever the phone is.
  const play = (at: Box, alpha = 1) => {
    move(c, l.parts.phone, phone, at, alpha);
    if (alpha <= 0 || game.empty) return;
    const k = at.w / phone.w, e = phone.edge * k;
    c.save();
    c.globalAlpha = alpha;
    c.beginPath(); c.roundRect(at.x + e, at.y + e, at.w - 2 * e, at.h - 2 * e, phone.r * k - e); c.clip();
    c.drawImage(game.canvas, at.x + e, at.y + e, at.w - 2 * e, at.h - 2 * e);
    c.restore();
  };
  const scene = (zoom: number) => move(c, l.parts.scene, { x: 0, y: 0, w: W, h: top }, { x: (-W * (zoom - 1)) / 2, y: (-top * (zoom - 1)) / 2, w: W * zoom, h: top * zoom });
  const finished = (t: number) => {
    scene(1 + 0.02 * t);
    if (l.panel) c.drawImage(l.parts.panel, 0, 0);
    c.drawImage(l.parts.copy, 0, 0);
    play(phone);
    c.drawImage(l.parts.game, 0, 0);
  };
  const smallLogo = (k: number, split = 0) => { const y = H > W * 1.5 ? H * 0.075 : 34, b = within(j.brandLogo, { x: W * 0.3, y, w: W * 0.4, h: top * 0.13 });
    if (creator) b.x = mix(W * 0.05, W * (1 - SPLIT / 2) - b.w / 2, split); /* In the corner, or above the game while it shows: clear of the creator's face. */ c.save(); c.globalAlpha = k; c.shadowColor = "rgba(0,0,0,.7)"; c.shadowBlur = 24; c.drawImage(j.brandLogo.img, b.x, b.y, b.w, b.h); c.restore(); };
  /** The brand gradient sweeps across and leaves the next scene behind it. */
  const sweep = (t: number, from: number, to: number, before: () => void, after: () => void) => {
    const x = clamp((t - from) / (to - from)), lead = mix(-W * 0.1, W * 1.9, x), tail = lead - W * 0.8;
    if (x < 1) before();
    if (x <= 0) return;
    if (x >= 1) { after(); return; }
    const slope = W * 0.18, shape = (edge: number) => { c.beginPath(); c.moveTo(-W, 0); c.lineTo(edge + slope, 0); c.lineTo(edge - slope, top); c.lineTo(-W, top); c.closePath(); };
    const g = c.createLinearGradient(tail, 0, lead, 0);
    const [a, b] = l.panel ? [l.panel.from, l.panel.to] : ["#ffffff", "#ffffff"];
    g.addColorStop(0, a); g.addColorStop(1, b);
    c.save(); shape(lead); c.fillStyle = g; c.fill(); c.restore();
    c.save(); shape(tail); c.clip(); after(); c.restore();
  };

  const offerFirst = (t: number) => {
    const p = l.panel!, open = ease(t, 0.95, 1.6), logoIn = ease(t, 1.5, 1.8), logoOut = ease(t, 2.6, 2.95), up = ease(t, 2.65, 3.15), settle = ease(t, 8, 8.7);
    scene(1.02 + 0.004 * t);
    const mid = { x: W / 2, y: (pTop + top) / 2 }, lb = within(l.gameLogo, { x: W * 0.14, y: mid.y - top * 0.2, w: W * 0.72, h: top * 0.4 });
    if (t < 3) move(c, l.parts.game, l.gameLogo, scaled(lb, mix(0.86, 1, logoIn)), logoIn * (1 - logoOut));
    if (up > 0) { const b = mixBox(big, phone, settle); play({ ...b, y: b.y + (1 - up) * (top - b.y) }); }
    if (settle > 0) { const k = ease(t, 8.3, 8.8); move(c, l.parts.game, l.gameLogo, scaled(l.gameLogo, mix(1.25, 1, k)), k); }
    fillPanel(c, { ...mixBox({ x: 0, y: -60, w: W, h: top + 60 }, p, open), r: p.r * open, from: p.from, to: p.to });
    const k0 = Math.min((W * 0.92) / l.copy.w, 1.3), start: Box = { w: l.copy.w * k0, h: l.copy.h * k0, x: (W - l.copy.w * k0) / 2, y: (top - l.copy.h * k0) / 2 };
    move(c, l.parts.copy, l.copy, mixBox(scaled(start, 1 + 0.02 * Math.min(t, 1)), l.copy, open));
  };
  const gameFirst = (t: number) => sweep(t, 2.5, 3.05, () => {
    const s = Math.max(W / j.background.w, top / j.background.h) * (1 + 0.015 * t), w = j.background.w * s, h = j.background.h * s, inK = ease(t, -0.25, 0.4);
    c.drawImage(j.background.img, (W - w) / 2, (top - h) / 2, w, h);
    play({ ...big, y: big.y + (1 - inK) * top * 0.5 });
    const room = top - (big.y + big.h), lg = within(l.gameLogo, { x: W * 0.2, y: big.y + big.h + room * 0.06, w: W * 0.6, h: room * 0.88 }), k = ease(t, 0.1, 0.5);
    move(c, l.parts.game, l.gameLogo, scaled(lg, mix(1.2, 1, k)), k);
    smallLogo(1);
  }, () => finished(t - 2.5));
  const ugc = (t: number) => sweep(t, creator!.seconds - 0.3, creator!.seconds + 0.25, () => {
    const from = creator!.seconds * CUT_IN, to = creator!.seconds * 0.75, k = ease(t, from, from + 0.4) * (1 - ease(t, to, to + 0.4));
    // The creator moves over to make room, so the game never covers their face.
    const over = W * SPLIT * k, edge = W - over;
    c.drawImage(person!.canvas, -over / 2, 0, W, top);
    if (k > 0) {
      const w = W * SPLIT, s = Math.max(w / j.background.w, top / j.background.h), bw = j.background.w * s, bh = j.background.h * s;
      c.save(); c.beginPath(); c.rect(edge, 0, over, top); c.clip();
      c.drawImage(j.background.img, edge + (w - bw) / 2, (top - bh) / 2, bw, bh);
      play({ ...big, x: big.x + W * SPLIT * (1 - k) });
      c.restore();
    }
    smallLogo(1, k);
    if (creator!.label) c.drawImage(creator!.label, 0, 0);
    if (creator!.hook && t < 3.2) { c.save(); c.globalAlpha = 1 - ease(t, 2.9, 3.2); c.drawImage(creator!.hook, 0, 0); c.restore(); }
  }, () => finished(t - creator!.seconds));

  try {
    for (let i = 0; i < total; i++) {
      if (ended !== null) throw new Error(`The video could not be written: ${log.slice(-500)}`);
      const t = i / FPS;
      if (t >= playFrom) await game.to(Math.floor((t - playFrom) * FPS + 1e-6));
      else if (i === 0) await game.to(0);
      if (person && t < creator!.seconds) await person.to(i);
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = "#000"; c.fillRect(0, 0, W, H);
      if (creator) ugc(t); else if (j.structure === "panel") offerFirst(t); else gameFirst(t);
      c.drawImage(l.parts.band, 0, 0);
      if (!enc.stdin.write(Buffer.from(canvas.data()))) await Promise.race([once(enc.stdin, "drain"), closed]);
      if (i % 10 === 0) { j.progress?.(i / total); await new Promise((ok) => setImmediate(ok)); }
    }
    if (game.empty || person?.empty) throw new Error("The recording could not be read from that point.");
    enc.stdin.end();
    await closed;
    if (ended !== 0) throw new Error(`The video could not be written: ${log.slice(-500)}`);
  } finally { game.stop(); person?.stop(); if (ended === null) enc.kill("SIGKILL"); }
  return { seconds };
}
const scaled = (b: Box, k: number): Box => ({ x: b.x - (b.w * (k - 1)) / 2, y: b.y - (b.h * (k - 1)) / 2, w: b.w * k, h: b.h * k });

/** Opens the finished file again and compares the disclaimer band, at points all through it, with how it should look. Returns the worst difference, 0 to 255. */
export async function bandDrift(file: string, l: Layers, seconds: number): Promise<number> {
  const { width: W, height: H, bandTop } = l, h = H - bandTop - 4, want = l.parts.band.getContext("2d").getImageData(0, bandTop + 4, W, h).data;
  const every = 0.5, sizes = W * h * 4;
  let worst = 0, count = 0, held = Buffer.alloc(0);
  await run(["-v", "error", "-i", file, "-an", "-vf", `fps=${1 / every},crop=${W}:${h}:0:${bandTop + 4}:exact=1,scale=in_color_matrix=bt709`, "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"], (d) => {
    held = Buffer.concat([held, d]);
    while (held.length >= sizes) {
      let sum = 0;
      for (let i = 0; i < sizes; i += 16) sum += Math.abs(held[i] - want[i]) + Math.abs(held[i + 1] - want[i + 1]) + Math.abs(held[i + 2] - want[i + 2]);
      worst = Math.max(worst, sum / ((sizes / 16) * 3)); count++;
      held = held.subarray(sizes);
    }
  });
  if (count < Math.floor(seconds / every) - 1) throw new Error("The finished video is shorter than it should be.");
  return worst;
}
