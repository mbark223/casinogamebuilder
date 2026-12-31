// Draws one static ad from real kit files and the partner's brand files. Nothing here invents art:
// the only things drawn from scratch are the text, the disclaimer band, the brand panel and the phone's outline.
import { existsSync } from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts, loadImage, type Canvas, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import sharp from "sharp";
import { SIZES, termsFor, type AdInput, type Drawn, type Layout, type SizeId } from "./ad-rules";
import type { Brand, Market } from "./brand";

export type Picture = { file: Buffer | string };
export type Sources = {
  logo: Picture; background: Picture; screen: Picture | null; character: Picture | null; symbols: Picture[];
  brandLogo: Picture; badge: Picture | null;
};
export type Box = { x: number; y: number; w: number; h: number };
export type Art = { img: Image; w: number; h: number };
type Fonts = { head: string; text: string; bold: string; help: string };
export type Loaded = Record<"logo" | "background" | "brandLogo", Art> & Record<"screen" | "character" | "badge", Art | null> & { symbols: Art[]; tint: [number, number, number] };

const FILES = { head: "montserrat/files/montserrat-latin-800-normal.woff2", text: "montserrat/files/montserrat-latin-500-normal.woff2", bold: "montserrat/files/montserrat-latin-700-normal.woff2", help: "barlow-condensed/files/barlow-condensed-latin-700-normal.woff2" };
/** The partner's own licensed fonts, if someone has put them in data/fonts/<partner>/ as head, text, bold and help. */
export function ownFonts(dataDir: string, partner: string): Partial<Fonts> {
  const found: Partial<Fonts> = {};
  for (const k of ["head", "text", "bold", "help"] as const) for (const ext of ["otf", "ttf", "woff2"]) {
    const at = path.join(dataDir, "fonts", partner, `${k}.${ext}`);
    if (!found[k] && existsSync(at)) found[k] = at;
  }
  return found;
}
const registered = new Set<string>();
export function fontFiles(dataDir: string, partner: string): Fonts {
  const own = ownFonts(dataDir, partner);
  return Object.fromEntries((["head", "text", "bold", "help"] as const).map((k) => [k, own[k] ?? path.join(/* turbopackIgnore: true */ process.cwd(), "node_modules/@fontsource", FILES[k])])) as Fonts;
}
function fontsFor(dataDir: string, partner: string): Fonts {
  const own = ownFonts(dataDir, partner), files = fontFiles(dataDir, partner), names = {} as Fonts;
  for (const k of ["head", "text", "bold", "help"] as const) {
    const file = files[k];
    names[k] = `ad-${own[k] ? partner : "stand-in"}-${k}`;
    if (registered.has(names[k])) continue;
    if (!GlobalFonts.registerFromPath(file, names[k])) throw new Error(`The font ${file} could not be loaded.`);
    registered.add(names[k]);
  }
  return names;
}

async function open(p: Picture, trim: boolean): Promise<Art> {
  let s = sharp(p.file, { limitInputPixels: 2e8 }).rotate();
  if (trim) s = sharp(await s.resize(2600, 2600, { fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 1 }).toBuffer()).trim({ background: "#00000000", threshold: 8 });
  else s = s.resize(2600, 2600, { fit: "inside", withoutEnlargement: true });
  const { data, info } = await s.png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true });
  return { img: await loadImage(data), w: info.width, h: info.height };
}
export async function loadSources(s: Sources): Promise<Loaded> {
  const maybe = (p: Picture | null, trim: boolean) => (p ? open(p, trim) : null);
  const [logo, background, brandLogo, screen, character, badge, symbols] = await Promise.all([
    open(s.logo, true), open(s.background, false), open(s.brandLogo, true), maybe(s.screen, false), maybe(s.character, true), maybe(s.badge, true), Promise.all(s.symbols.map((p) => open(p, true)))]);
  const { data } = await sharp(s.background.file).resize(1, 1, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { logo, background, brandLogo, screen, character, badge, symbols, tint: [data[0], data[1], data[2]] };
}

export const color = (b: Brand, name: RegExp, otherwise: string) => b.colors.find((c) => name.test(c.name))?.hex ?? otherwise;
const fitIn = (a: { w: number; h: number }, b: Box): Box => {
  const k = Math.min(b.w / a.w, b.h / a.h), w = a.w * k, h = a.h * k;
  return { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h };
};

export const panelColors = (b: Brand) => {
  const plain = color(b, /disclaimer|band/i, "#333333");
  return { from: color(b, /^red orange$/i, plain), to: color(b, /^orange$/i, plain) };
};
export function fillPanel(c: SKRSContext2D, p: Box & { r: number; from: string; to: string }) {
  const g = c.createLinearGradient(p.x, Math.max(0, p.y), p.x + p.w, p.y + p.h);
  g.addColorStop(0, p.from); g.addColorStop(1, p.to);
  c.save();
  c.shadowColor = "rgba(0,0,0,.5)"; c.shadowBlur = 40; c.shadowOffsetY = 10;
  c.fillStyle = g; c.beginPath(); c.roundRect(p.x, p.y, p.w, p.h, p.r); c.fill();
  c.restore();
}

/** Where each size keeps its text, and how large its small print starts out. */
const FOOT: Record<SizeId, { left: number; right: number; bottom: number; terms: number; help: number; top: number }> = {
  square: { left: 50, right: 50, bottom: 32, terms: 17.5, help: 32, top: 56 },
  portrait: { left: 56, right: 56, bottom: 40, terms: 20, help: 36, top: 70 },
  story: { left: 52, right: 52, bottom: 302, terms: 20, help: 46, top: 200 },
  tiktok: { left: 52, right: 167, bottom: 462, terms: 19, help: 45, top: 236 },
  landscape: { left: 36, right: 36, bottom: 16, terms: 15.5, help: 25, top: 36 },
};

/** Back to front. Video moves these around; a static is all of them flattened. */
const PARTS = ["scene", "panel", "copy", "phone", "game", "band"] as const;
export type Part = (typeof PARTS)[number];
export type Layers = {
  parts: Record<Part, Canvas>; drawn: Drawn; width: number; height: number; bandTop: number;
  panel: (Box & { r: number; from: string; to: string }) | null;
  /** The brand logo and headline together. */
  copy: Box;
  phone: (Box & { edge: number; r: number }) | null; gameLogo: Box; gameArea: Box;
};
type Drawing = { input: AdInput; size: SizeId; brand: Brand; market: Market; art: Loaded; dataDir: string };

export async function composeAd(o: Drawing): Promise<{ png: Buffer; drawn: Drawn }> {
  const l = drawLayers(o), canvas = createCanvas(l.width, l.height), c = canvas.getContext("2d");
  for (const p of PARTS) c.drawImage(l.parts[p], 0, 0);
  return { png: await sharp(await canvas.encode("png")).png({ compressionLevel: 9 }).toBuffer(), drawn: l.drawn };
}

export function drawLayers(o: Drawing): Layers {
  const { input, brand, market, art } = o, { width: W, height: H } = SIZES[o.size], foot = FOOT[o.size];
  const parts = Object.fromEntries(PARTS.map((p) => [p, createCanvas(W, H)])) as Record<Part, Canvas>;
  let c = parts.scene.getContext("2d");
  const on = (p: Part) => { c = parts[p].getContext("2d"); c.imageSmoothingQuality = "high"; };
  on("scene");
  const none: Box = { x: 0, y: 0, w: 0, h: 0 };
  let panelBox: Layers["panel"] = null, copyBox = none, phoneBox: Layers["phone"] = null, logoBox = none, gameArea = none;
  const f = fontsFor(o.dataDir, brand.slug);
  const tall = art.screen ? art.screen.h > art.screen.w : false;
  const layout: Layout = o.size === "landscape" ? "side" : input.layout !== "auto" ? input.layout : tall ? "side" : "panel";
  const drawn: Drawn = { width: W, height: H, layout, texts: [], images: [], limits: { bottom: H - foot.bottom + 2, right: W - foot.right + 2 }, enlarged: [] };
  const setFont = (name: string, px: number) => { c.font = `${px}px "${name}"`; };
  const put = (a: Art, b: Box, what?: string) => {
    c.drawImage(a.img, b.x, b.y, b.w, b.h);
    if (what) { drawn.images.push(what); drawn.enlarged.push({ what, times: b.w / a.w }); }
  };
  const cover = (a: Art, b: Box, what?: string) => {
    const k = Math.max(b.w / a.w, b.h / a.h), sw = b.w / k, sh = b.h / k;
    c.drawImage(a.img, (a.w - sw) / 2, (a.h - sh) / 2, sw, sh, b.x, b.y, b.w, b.h);
    if (what) { drawn.images.push(what); drawn.enlarged.push({ what, times: k }); }
  };
  const shadow = (blur: number, y: number, tone = "rgba(0,0,0,.5)") => { c.shadowColor = tone; c.shadowBlur = blur; c.shadowOffsetY = y; };
  const flat = () => { c.shadowColor = "transparent"; c.shadowBlur = 0; c.shadowOffsetY = 0; };

  // The disclaimer is measured first, because everything else has to fit above it.
  const plan = planFooter(c, f, input, market, W, H, foot, art.badge), bandTop = plan.top;
  scene();
  if (layout === "side") side(); else panel();
  drawBand();
  return { parts, drawn, width: W, height: H, bandTop, panel: panelBox, copy: copyBox, phone: phoneBox, gameLogo: logoBox, gameArea };

  function drawBand() {
    on("band");
    c.fillStyle = color(brand, /disclaimer|band/i, "#111111");
    c.fillRect(0, bandTop, W, H - bandTop);
    c.fillStyle = "#fff";
    c.textBaseline = "alphabetic";
    c.textAlign = "left";
    if (plan.badge && art.badge) put(art.badge, plan.badge, "badge");
    for (const t of plan.words) {
      setFont(t.font, t.px);
      c.fillText(t.text, t.x, t.y);
      drawn.texts.push({ role: t.role, text: t.text, px: t.px, left: t.x, right: t.x + c.measureText(t.text).width, bottom: t.y + t.px * 0.22 });
    }
    if (plan.rule) c.fillRect(plan.rule.x, plan.rule.y, plan.rule.w, plan.rule.h);
  }

  function scene() {
    cover(art.background, { x: 0, y: 0, w: W, h: bandTop }, "background");
    const [r, g, b] = art.tint.map((v) => Math.round(v * 0.16 + 6)), dark = (a: number) => `rgba(${r},${g},${b},${a})`;
    const wash = layout === "side" ? c.createLinearGradient(0, 0, W, 0) : c.createLinearGradient(0, 0, 0, bandTop);
    if (layout === "side") { wash.addColorStop(0, dark(0.93)); wash.addColorStop(0.46, dark(0.82)); wash.addColorStop(1, dark(0.25)); }
    else { wash.addColorStop(0, dark(0.55)); wash.addColorStop(0.45, dark(0.05)); wash.addColorStop(1, dark(0.35)); }
    c.fillStyle = wash;
    c.fillRect(0, 0, W, bandTop);
  }

  function side() {
    on("copy");
    const usable = W - (o.size === "tiktok" ? foot.right - 40 : 0), wide = o.size === "landscape";
    const colW = wide ? W * 0.4 : usable * 0.415, left: Box = { x: foot.left + (wide ? 6 : 10), y: foot.top, w: colW, h: bandTop - foot.top - (wide ? 26 : 50) };
    copyBox = left;
    const story = H > W * 1.5, logoH = story ? left.h * 0.25 : left.h * (wide ? 0.34 : 0.32);
    const mark = fitIn(art.brandLogo, { x: left.x + left.w * 0.12, y: left.y, w: left.w * 0.76, h: logoH });
    put(art.brandLogo, { ...mark, y: left.y }, "brand logo");
    const from = left.y + mark.h + (wide ? 26 : story ? 70 : 50);
    const room: Box = { x: left.x, y: from, w: left.w, h: left.y + left.h - from };
    const wantsCharacter = story && !!art.character;
    if (wantsCharacter) room.h *= 0.6;
    headline(room, "middle", true);
    if (wantsCharacter) {
      const y = room.y + room.h + 20, b = fitIn(art.character!, { x: 10, y, w: colW + 50, h: bandTop - y });
      shadow(30, 10); put(art.character!, { ...b, y: bandTop - b.h }, "character"); flat();
    }
    const x = left.x + left.w + (wide ? 40 : 44);
    game({ x, y: foot.top - (story ? 10 : 20), w: usable - x - (wide ? 40 : 34), h: bandTop - foot.top + (story ? -20 : 20) }, !story);
  }

  function panel() {
    const story = H > W * 1.5, tiktok = o.size === "tiktok", pw = W * (tiktok ? 0.76 : 0.8), px = tiktok ? foot.left - 10 : (W - pw) / 2, ph = story ? foot.top + W * 0.32 : H * (H > W ? 0.3 : 0.335);
    on("panel");
    const p = panelBox = { x: px, y: -60, w: pw, h: ph + 60, r: 44, ...panelColors(brand) };
    fillPanel(c, p);
    on("copy");
    const top = story ? foot.top : 50, inside: Box = { x: px + pw * 0.06, y: top, w: pw * 0.88, h: ph - top - 48 };
    copyBox = inside;
    const mark = fitIn(art.brandLogo, { x: inside.x, y: inside.y, w: inside.w * 0.4, h: inside.h });
    put(art.brandLogo, mark, "brand logo");
    headline({ x: inside.x + inside.w * 0.47, y: inside.y, w: inside.w * 0.53, h: inside.h }, "middle", false);
    const w = W - (tiktok ? foot.right - 30 : 0);
    game({ x: 44, y: ph + 26, w: w - 88, h: bandTop - ph - 50 }, false);
  }

  /** The game's logo over a phone showing the real game, or over its symbols when the kit has no screenshot. */
  function game(b: Box, cut: boolean) {
    const s = art.screen;
    gameArea = b;
    on("game");
    if (!s) return symbols(b);
    const up = s.h > s.w, ratio = Math.min(2.17, Math.max(1.5, up ? s.h / s.w : s.w / s.h));
    const [lw, lh] = [b.w * (up || b.h > b.w ? 1 : 0.72), b.h * (up ? 0.24 : b.h > b.w ? 0.34 : 0.36)];
    const logo = fitIn(art.logo, { x: b.x + (b.w - lw) / 2, y: b.y, w: lw, h: lh });
    logo.y = b.y;
    let phone: Box;
    const start = b.y + logo.h * 0.68;
    if (up) {
      const room = b.y + b.h - start;
      const w = Math.min(b.w * 0.94, (cut ? room * 1.35 : room) / ratio);
      const spare = cut ? 0 : Math.max(0, room - w * ratio) / 2;
      phone = { x: b.x + (b.w - w) / 2, y: start + spare, w, h: w * ratio };
      logo.y += spare;
    } else {
      const w = Math.min(b.w * 0.96, (b.y + b.h - start) * ratio);
      const h = w / ratio, spare = b.y + b.h - start - h;
      phone = { x: b.x + (b.w - w) / 2, y: start + spare / 2, w, h };
      logo.y += spare / 2;
    }
    phoneBox = { ...phone, edge: Math.min(phone.w, phone.h) * 0.03, r: Math.min(phone.w, phone.h) * 0.12 };
    logoBox = logo;
    on("phone");
    handset(s, phone);
    on("game");
    shadow(26, 8); put(art.logo, logo, "game logo"); flat();
  }

  function handset(s: Art, b: Box) {
    const short = Math.min(b.w, b.h), edge = short * 0.03, r = short * 0.12, accent = color(brand, /^orange yellow$/i, "#ffffff");
    c.save();
    shadow(short * 0.09, 0, accent); c.fillStyle = "#0b0b0d"; c.beginPath(); c.roundRect(b.x, b.y, b.w, b.h, r); c.fill(); flat();
    c.lineWidth = Math.max(2, short * 0.007); c.strokeStyle = "#8d8f94"; c.stroke();
    c.beginPath(); c.roundRect(b.x + edge, b.y + edge, b.w - 2 * edge, b.h - 2 * edge, r - edge); c.clip();
    cover(s, { x: b.x + edge, y: b.y + edge, w: b.w - 2 * edge, h: b.h - 2 * edge }, "game screenshot");
    c.restore();
  }

  function symbols(b: Box) {
    const who = art.character && !drawn.images.includes("character") ? art.character : null;
    const logo = fitIn(art.logo, { x: b.x, y: b.y, w: b.w, h: b.h * (who ? 0.4 : 0.52) });
    logo.y = b.y + b.h * 0.04;
    logoBox = logo;
    const all = art.symbols.slice(0, who ? 2 : b.w > b.h * 1.4 ? 5 : 3), cells = who ? 3 : all.length, rowH = b.h * (who ? 0.28 : 0.32), cell = b.w / cells, y = b.y + b.h - rowH - b.h * 0.04;
    if (who) { const h: Box = fitIn(who, { x: b.x, y: logo.y + logo.h, w: b.w, h: b.y + b.h - logo.y - logo.h }); shadow(26, 8); put(who, h, "character"); flat(); }
    shadow(22, 8);
    all.forEach((s, i) => put(s, fitIn(s, { x: b.x + cell * (who ? i * 2 : i) + cell * 0.04, y, w: cell * 0.92, h: rowH }), "symbol"));
    put(art.logo, logo, "game logo");
    flat();
  }

  /** Every line is set as wide as the column, like the partner's own lockups, then the stack is scaled to fit. */
  function headline(b: Box, at: "top" | "middle", accents: boolean) {
    const lines = input.lines.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const small = /^-(.+)-$/.exec(l), hot = /^\*(.+)\*$/.exec(l), text = (small?.[1] ?? hot?.[1] ?? l).trim();
      return { text, show: text.toUpperCase(), small: !!small, hot: !!hot };
    });
    const extras = [input.code.trim() && { role: "code" as const, text: `Use code ${input.code.trim()}` }, input.cta.trim() && { role: "cta" as const, text: input.cta.trim() }].filter((e) => !!e);
    const cap = b.w * 0.31;
    const sized = lines.map((l) => {
      setFont(f.head, 100);
      const full = (b.w / c.measureText(l.show).width) * 100;
      return { ...l, px: l.small ? Math.min(b.w * 0.066, full * 0.72) : Math.min(cap, full) };
    });
    const capH = 0.72;
    /** Room above line i: more when the line above has a comma or another letter that hangs down. */
    const gapOf = (i: number) => Math.max(sized[i].px * 0.2, b.w * 0.032, /[,;Q]/.test(sized[i - 1].show) ? sized[i - 1].px * 0.24 : 0);
    const extraPx = b.w * 0.07, extraH = extras.length * extraPx * 2.5;
    const total = sized.reduce((n, l, i) => n + l.px * capH + (i ? gapOf(i) : 0), 0) + extraH;
    const k = Math.min(1, b.h / total), mid = b.x + b.w / 2;
    let y = b.y + (at === "middle" ? (b.h - total * k) / 2 : 0);
    c.textAlign = "center"; c.textBaseline = "alphabetic";
    sized.forEach((l, i) => {
      const px = l.px * k;
      if (i) y += gapOf(i) * k;
      y += px * capH;
      setFont(f.head, px);
      const w = c.measureText(l.show).width;
      c.fillStyle = l.hot && accents ? color(brand, /^orange yellow$/i, "#fff") : "#fff";
      c.fillText(l.show, mid, y);
      if (l.small) for (const s of [-1, 1]) {
        const inner = w / 2 + px * 0.5, len = (b.w * k) / 2 - inner;
        if (len > 8) c.fillRect(s < 0 ? mid - inner - len : mid + inner, y - px * 0.4, len, Math.max(2, px * 0.08));
      }
      drawn.texts.push({ role: "headline", text: l.text, px, left: mid - w / 2, right: mid + w / 2, bottom: y });
    });
    for (const e of extras) {
      const px = extraPx * k;
      y += px * 0.7;
      setFont(f.bold, px);
      const w = c.measureText(e.text).width, h = px * 1.75;
      c.beginPath(); c.roundRect(mid - w / 2 - px, y, w + 2 * px, h, e.role === "cta" ? h / 2 : 6);
      if (e.role === "cta") { c.fillStyle = "#fff"; c.fill(); c.fillStyle = "#1a1012"; }
      else { c.strokeStyle = "#fff"; c.lineWidth = 2; c.stroke(); c.fillStyle = "#fff"; }
      c.fillText(e.text, mid, y + h / 2 + px * 0.35);
      drawn.texts.push({ role: e.role, text: e.text, px, left: mid - w / 2, right: mid + w / 2, bottom: y + h });
      y += h;
    }
    c.textAlign = "left";
  }
}

/** The line that says a creator is not a real person, under the partner's logo in the corner. */
export function drawLabel(text: string, size: SizeId, bandTop: number, dataDir: string, partner: string): Canvas {
  const { width: W, height: H } = SIZES[size], canvas = createCanvas(W, H), c = canvas.getContext("2d"), px = W * 0.034;
  c.font = `${px}px "${fontsFor(dataDir, partner).bold}"`; c.textBaseline = "alphabetic";
  const x = W * 0.05, y = (H > W * 1.5 ? H * 0.075 : 34) + bandTop * 0.13 + 16, w = c.measureText(text).width + px * 1.2;
  c.fillStyle = "rgba(0,0,0,.78)"; c.beginPath(); c.roundRect(x, y, w, px * 1.8, px * 0.3); c.fill();
  c.fillStyle = "#fff"; c.fillText(text, x + px * 0.6, y + px * 1.25);
  return canvas;
}

/** The caption over a creator's first seconds: dark words on white bars, clear of what the app covers. */
export function drawHook(text: string, size: SizeId, bandTop: number, dataDir: string, partner: string): Canvas {
  const { width: W, height: H } = SIZES[size], canvas = createCanvas(W, H), c = canvas.getContext("2d"), f = fontsFor(dataDir, partner);
  const px = W * 0.058, room = W - 2 * Math.max(FOOT[size].left, FOOT[size].right) - px;
  c.font = `${px}px "${f.bold}"`; c.textAlign = "center"; c.textBaseline = "alphabetic";
  const lines = [""];
  for (const word of text.split(/\s+/)) { const longer = `${lines.at(-1)} ${word}`.trim(); if (lines.at(-1) && c.measureText(longer).width > room) lines.push(word); else lines[lines.length - 1] = longer; }
  const step = px * 1.5, top = bandTop * 0.9 - lines.length * step;
  c.fillStyle = "#fff";
  lines.forEach((l, i) => { const w = c.measureText(l).width + px; c.beginPath(); c.roundRect((W - w) / 2, top + i * step, w, step + 1, px * 0.25); c.fill(); });
  c.fillStyle = "#111";
  lines.forEach((l, i) => c.fillText(l, W / 2, top + i * step + px * 1.1));
  return canvas;
}

type Word = { role: "terms" | "help"; text: string; font: string; px: number; x: number; y: number };
type Plan = { top: number; words: Word[]; badge: Box | null; rule: Box | null };

/** The sentence with the condition that matters most is bold, as on the partner's ads. */
const runs = (terms: string) => terms.split(/(?<=[.?!®])\s+(?=[A-Z0-9])/).map((s) => ({ text: s, bold: /^Must (register|wager|bet|deposit)\b/i.test(s) }));

function wrap(c: SKRSContext2D, parts: { text: string; bold: boolean }[], f: Fonts, px: number, width: number) {
  const lines: { text: string; font: string; x: number }[][] = [[]];
  let x = 0;
  for (const p of parts) for (const word of p.text.split(" ")) {
    const font = p.bold ? f.bold : f.text;
    c.font = `${px}px "${font}"`;
    const w = c.measureText(word).width, space = c.measureText(" ").width;
    if (x && x + w > width) { lines.push([]); x = 0; }
    const line = lines.at(-1)!, last = line.at(-1);
    if (last?.font === font) last.text += ` ${word}`; else line.push({ text: word, font, x });
    x += w + space;
  }
  return lines;
}

function planFooter(c: SKRSContext2D, f: Fonts, input: AdInput, m: Market, W: number, H: number, foot: (typeof FOOT)[SizeId], badge: Art | null): Plan {
  const end = H - foot.bottom, terms = termsFor(m, input), words: Word[] = [];
  let y = end, rule: Box | null = null;
  const width = W - foot.left - foot.right;
  if (m.callout) {
    // One line when it fits, otherwise its sentences side by side in two short columns.
    const parts = m.callout.toUpperCase().split(/(?<=\.)\s+/).map((s) => s.replace(/\.$/, ""));
    let px = foot.help;
    const across = (size: number) => { c.font = `${size}px "${f.help}"`; return parts.reduce((n, p) => n + c.measureText(p).width, 0) + size * 2.2 * (parts.length - 1); };
    const oneLine = across(px) <= width || H < W * 1.5;
    while (oneLine && across(px) > width) px -= 0.5;
    c.font = `${px}px "${f.help}"`;
    const columns = parts.map((p) => {
      if (oneLine) return [p];
      const w = p.split(" ");
      let best = [p], widest = Infinity;
      for (let i = 1; i < w.length; i++) {
        const two = [w.slice(0, i).join(" "), w.slice(i).join(" ")], n = Math.max(...two.map((t) => c.measureText(t).width));
        if (n < widest) { widest = n; best = two; }
      }
      return best;
    });
    const rows = Math.max(...columns.map((q) => q.length)), step = px * 0.98, top = end - px * 0.2 - step * (rows - 1);
    let x = foot.left;
    columns.forEach((q, i) => {
      if (i) { rule = { x: x - px * 1.1 - 1.5, y: top - px * 0.72, w: 3, h: step * (rows - 1) + px * 0.74 }; }
      q.forEach((t, r) => words.push({ role: "help", text: t, font: f.help, px, x, y: top + step * r }));
      x += Math.max(...q.map((t) => c.measureText(t).width)) + px * 2.2;
    });
    y = top - px * 0.72 - px * 0.5;
  }
  let mark: Box | null = null, x = foot.left, room = width;
  if (badge) {
    const h = Math.max(46, W * 0.047), w = (badge.w / badge.h) * h;
    mark = { x, y: 0, w, h };
    x += w + 26; room -= w + 26;
  }
  // Short disclaimers get larger print. Long ones shrink until they take a fifth of the ad.
  let px = m.callout ? foot.terms : foot.terms * 1.12, lines = wrap(c, runs(terms), f, px, room);
  while (px > 10 && lines.length * px * 1.16 > H * 0.13) lines = wrap(c, runs(terms), f, (px -= 0.25), room);
  const step = px * 1.16, blockH = lines.length * step;
  let top = y - blockH;
  if (mark) {
    const h = Math.max(mark.h, blockH);
    mark.y = y - h + (h - mark.h) / 2;
    top = y - h + (h - blockH) / 2;
  }
  lines.forEach((line, i) => line.forEach((t) => words.push({ role: "terms", text: t.text, font: t.font, px, x: x + t.x, y: top + step * i + px * 0.92 })));
  const first = Math.min(top, mark?.y ?? top);
  return { top: Math.round(first - (H > W * 1.5 ? 30 : H < W ? 16 : 26)), words, badge: mark, rule };
}
