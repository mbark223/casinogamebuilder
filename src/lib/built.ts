// Where each partner's games are live, and the ads built here. Kept apart from games and kits, which know nothing about partners.
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import sharp from "sharp";
import { AD_FORMATS, checkDrawn, checkInput, CREATOR, EXTRAS, FILMS, MAX_HOOK, recordingNeeded, SIZES, termsFor, type AdFormat, type AdInput, type SizeId, type Structure } from "./ad-rules";
import { readBrand, type Brand, type Market } from "./brand";
import { composeAd, drawHook, drawLayers, loadSources, ownFonts, type Picture } from "./compose";
import { readClip } from "./creators";
import { bandDrift, makeFilm, still } from "./film";
import { UserError, type Asset, type Game, type Library } from "./library";
import { checkSpoken } from "./persona";
import { checkPlayable, forNetwork, makePlayable, NETWORKS, plainSymbols, snapchatZip, topSymbol, type Network } from "./playable";

/** "making" while a video is being drawn, "failed" when it could not be. */
export type State = "making" | "done" | "failed";
export type Built = {
  id: string; setId: string; partner: string; gameId: string | null; gameTitle: string; market: string; format: AdFormat; /** "any" for playables, which fit any screen. */ size: SizeId | "any";
  input: AdInput; /** The small print on it. */ printed: string; problems: string[]; notes: string[]; approved: boolean; made: string; state: State; /** 0 to 1. */ progress: number;
};
type Row = { id: string; set_id: string; partner: string; game_id: string | null; game_title: string; market: string; format: AdFormat; size: SizeId | "any"; input: AdInput; printed: string; problems: string[]; notes: string[]; approved_at: Date | null; created_at: Date; state: State };

// Videos take a while, so they are drawn one at a time after the page has answered. Kept on globalThis so that every route sees the same line.
const holder = globalThis as unknown as { adLine?: { last: Promise<void>; waiting: Map<string, number> } };
const line = () => (holder.adLine ??= { last: Promise.resolve(), waiting: new Map() });
/** Resolves when nothing is left to draw. */
export const allDrawn = () => line().last;

const STOPPED = "The app was stopped while this was being made. Build it again.";
function toBuilt(r: Row): Built {
  const progress = line().waiting.get(r.id), lost = r.state === "making" && progress === undefined;
  return { id: r.id, setId: r.set_id, partner: r.partner, gameId: r.game_id, gameTitle: r.game_title, market: r.market, format: r.format, size: r.size, input: { ...EXTRAS, ...r.input }, printed: r.printed,
    problems: lost ? [STOPPED] : r.problems, notes: r.notes, approved: !!r.approved_at, made: new Date(r.created_at).toISOString(), state: lost ? "failed" : r.state, progress: progress ?? 1 };
}
const EXT: Record<AdFormat, string> = { static: "png", video: "mp4", ugc: "mp4", playable: "html" };
const fileOf = (dataDir: string, id: string, format: AdFormat) => path.join(dataDir, "built", `${id}.${EXT[format]}`);

/** Game id to the places it is live in, as someone ticked them by hand. */
export async function liveGames(lib: Library, partner: string): Promise<Map<string, string[]>> {
  const rows = await lib.rows<{ game_id: string; place: string }>("select game_id, place from live_games where partner = $1 order by place", [partner]);
  return new Map([...Map.groupBy(rows, (r) => r.game_id)].map(([id, r]) => [id, r.map((x) => x.place)]));
}
/** One game in one place. */
export type Cell = [gameId: string, place: string];
/** Ticks or clears any number of boxes, all or none of them. */
export async function setLive(lib: Library, partner: string, cells: Cell[], on: boolean) {
  const list = "(select (c->>0)::uuid as game_id, c->>1 as place from jsonb_array_elements($2::jsonb) c)";
  if (on) await lib.rows(`insert into live_games (partner, game_id, place) select distinct $1, c.game_id, c.place from ${list} c join games g on g.id = c.game_id on conflict do nothing`, [partner, JSON.stringify(cells)]);
  else await lib.rows(`delete from live_games l using ${list} c where l.partner = $1 and l.game_id = c.game_id and l.place = c.place`, [partner, JSON.stringify(cells)]);
}

type Choice = { logos: Asset[]; backgrounds: Asset[]; screens: Asset[]; characters: Asset[]; symbols: Asset[]; recordings: Asset[] };
const area = (a: Asset) => (a.width ?? 0) * (a.height ?? 0);
/** Players hold their phones upright, so recordings made that way come first if they are sharp enough. */
const upright = (a: Asset) => Number(a.height! > a.width! && a.width! >= 720);
const FRENCH = /(^|[^a-z])(fr|frca|french|francais)([^a-z]|$)/i, NOT_PLAY = /paytable|splash|loading|help|menu|rules|legal|selection|attract|attarct|topper|texture|icon|banner|tile/i;
/** The kit files that fit each part of an ad, best first. */
export function artFor(assets: Asset[]): Choice {
  const images = assets.filter((a) => a.kind === "image" && a.width && a.height && !a.problem), of = (c: string) => images.filter((a) => a.category === c);
  const art = of("key-art");
  const symbols = [...Map.groupBy(of("symbols").filter((a) => a.transparent && a.width! >= 120), (a) => a.path.toLowerCase().replace(/^.*\//, "").replace(/(@\d+x)?\.[^.]+$/, "")).values()].map((s) => s.sort((a, b) => area(b) - area(a))[0]);
  const playing = (a: Asset) => (FRENCH.test(a.path) ? 4 : 0) + (/base|main/i.test(a.path) ? -1 : 0) + (a.transparent ? 1 : 0) + (Math.min(a.width!, a.height!) < 900 ? 1 : 0);
  return {
    logos: of("logo").filter((a) => a.transparent && a.width! >= 200)
      // The squarer a logo is, the better it sits on top of a phone.
      .sort((a, b) => Math.abs(Math.log(a.width! / a.height! / 2)) - Math.abs(Math.log(b.width! / b.height! / 2))),
    backgrounds: art.filter((a) => !a.transparent && Math.min(a.width!, a.height!) >= 500).sort((a, b) => Number(b.isBackground) - Number(a.isBackground) || area(b) - area(a)),
    screens: images.filter((a) => /screen|gameplay|(^|[^a-z])ss_/i.test(a.path) && a.category !== "symbols" && a.category !== "logo" && Math.min(a.width!, a.height!) >= 500 && !NOT_PLAY.test(a.path))
      .sort((a, b) => playing(a) - playing(b) || area(b) - area(a) || a.path.localeCompare(b.path)),
    characters: art.filter((a) => a.transparent && !a.isBackground && Math.min(a.width!, a.height!) >= 300),
    symbols: symbols.sort((a, b) => area(b) - area(a) || a.path.localeCompare(b.path)),
    recordings: assets.filter((a) => a.category === "recordings" && a.kind === "video" && a.width && a.height && a.duration && !a.problem)
      .sort((a, b) => Number(FRENCH.test(a.path)) - Number(FRENCH.test(b.path)) || upright(b) - upright(a) || area(b) - area(a) || a.path.localeCompare(b.path)),
  };
}

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.replace(/\r/g, "").slice(0, max).trim() : "");
const num = (v: unknown, min: number, max: number, otherwise: number) => (Number.isFinite(Number(v)) && v !== "" && v !== null ? Math.min(max, Math.max(min, Number(v))) : otherwise);
const day = (v: unknown) => (/^\d{4}-\d\d-\d\d$/.test(str(v)) ? str(v) : "");
export function parseInput(b: any): AdInput {
  const strings = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x)).filter(Boolean))] : []);
  const format: AdFormat = Object.hasOwn(AD_FORMATS, str(b?.format)) ? b.format : "static", fits: readonly string[] = AD_FORMATS[format].sizes;
  const sizes = strings(b?.sizes).filter((s): s is SizeId => Object.hasOwn(SIZES, s) && fits.includes(s));
  if (!sizes.length && format !== "playable") throw new UserError("Pick at least one size.");
  return {
    partner: str(b.partner), gameId: str(b.gameId), market: str(b.market), places: strings(b.places),
    headline: str(b.headline), lines: str(b.lines, 400), terms: str(b.terms, 3000), code: str(b.code, 30), cta: str(b.cta, 40), starts: day(b.starts), ends: day(b.ends),
    sizes, layout: b.layout === "side" || b.layout === "panel" ? b.layout : "auto",
    art: { logo: str(b.art?.logo), background: str(b.art?.background), screen: str(b.art?.screen), character: str(b.art?.character), symbol: str(b.art?.symbol) },
    format,
    film: { recording: str(b.film?.recording), start: num(b.film?.start, 0, 36000, 0), structure: Object.hasOwn(FILMS, str(b.film?.structure)) ? b.film.structure as Structure : "panel", sound: b.film?.sound !== false },
    ugc: { clip: str(b.ugc?.clip), start: num(b.ugc?.start, 0, 36000, 0), seconds: num(b.ugc?.seconds, CREATOR.min, CREATOR.max, EXTRAS.ugc.seconds), hook: str(b.ugc?.hook, MAX_HOOK).replace(/\s+/g, " ") },
    links: { ios: str(b.links?.ios, 500), android: str(b.links?.android, 500) },
  };
}

async function bytes(open: () => Readable): Promise<Buffer> {
  const all: Buffer[] = [];
  for await (const part of open()) all.push(part as Buffer);
  return Buffer.concat(all);
}

const printed = (m: Market, input: AdInput) => [termsFor(m, input), m.callout].join("\n");
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/** Makes every size, checks each one, and keeps them all. The ones with problems are held back. Videos are finished later. */
export async function buildAds(lib: Library, dataDir: string, input: AdInput): Promise<string> {
  const brand = await readBrand(dataDir, input.partner), market = brand?.markets.find((m) => m.id === input.market);
  if (!brand || !market) throw new UserError("Pick a partner and a market.");
  const game = await lib.gameById(input.gameId);
  if (!game) throw new UserError("This game is no longer in the library.");
  if (game.placeholder) throw new UserError("This is a placeholder kit. Ads can only use real kits.");
  const { format } = input, ready = game.readiness.find((r) => r.format === format)!;
  if (!ready.ready) throw new UserError(`This kit is not ready for ${FORMAT_WORDS[format]}. It needs ${ready.missing.join(", ")}.`);

  const can = artFor(game.assets), moving = format === "video" || format === "ugc";
  const read = async (a: Asset) => bytes((await lib.readAsset(a.id))!.open);
  const pick = async (from: Asset[], id: string, what: string, needed: boolean): Promise<Picture | null> => {
    if (!id && !needed) return null;
    const a = id ? from.find((x) => x.id === id) : from[0];
    if (!a) throw new UserError(`The kit has no ${what} that can be used here.`);
    return { file: await read(a) };
  };
  const logoFile = brand.logos.find((l) => l.on === "dark" && !l.file.endsWith(".svg")) ?? brand.logos.find((l) => l.on === "dark");
  if (!logoFile) throw new UserError(`${brand.name} has no logo for dark backgrounds.`);
  const file = (name: string) => ({ file: path.join(dataDir, "brands", brand.slug, name) });
  const logo = (await pick(can.logos, input.art.logo, "transparent logo", true))!;

  const words = checkInput(input, brand, (await liveGames(lib, brand.slug)).get(game.id) ?? [], today());
  if (format === "ugc") {
    const c = await readClip(lib, dataDir, input.ugc.clip);
    if (c?.ai) { const spoken = checkSpoken(c.ai, input.headline, input.ugc.hook, market.offer === "never" ? market.name : null); words.problems.push(...spoken.problems); words.notes.push(...spoken.notes); }
  }
  const setId = randomUUID();
  await mkdir(path.join(dataDir, "built"), { recursive: true });
  const keep = async (size: SizeId | "any", state: State, seen = { problems: [] as string[], notes: [] as string[] }, id = randomUUID()) => {
    await lib.rows(
      `insert into built_ads (id, set_id, partner, game_id, game_title, market, size, input, problems, notes, printed, format, state) values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12,$13)`,
      [id, setId, brand.slug, game.id, game.title, market.id, size, JSON.stringify(input), JSON.stringify([...words.problems, ...seen.problems]), JSON.stringify([...words.notes, ...seen.notes]), printed(market, input), format, state]);
    return id;
  };

  if (format === "playable") {
    const reel = game.assets.filter((a) => a.category === "reel" && a.kind === "image" && !a.problem), plain = plainSymbols(can.symbols), win = can.symbols.find((s) => s.id === input.art.symbol) ?? topSymbol(plain)!, symbols = [win, ...plain.filter((s) => s !== win)], back = reel.filter((a) => !a.transparent && /back(?!ground)/i.test(a.path) && a.width! >= 200).sort((a, b) => area(b) - area(a))[0];
    const html = await makePlayable({ input, brand, market, dataDir, art: {
      logo: logo.file as Buffer, background: (await pick(can.backgrounds, input.art.background, "background", true))!.file as Buffer,
      frames: await Promise.all(reel.filter((a) => a.transparent).map(read)), back: back ? await read(back) : null, symbols: await Promise.all(symbols.map(read)),
      brandLogo: await readFile(file(logoFile.file).file), badge: market.badge ? await readFile(file(market.badge).file) : null,
    } });
    const notes = [...(input.links.ios && input.links.android ? [] : ["The store links are not filled in, so only the Meta and Moloco files can be downloaded."]), ...(html.length > NETWORKS.meta.max * 1e6 ? [`At ${(html.length / 1e6).toFixed(1)} MB this is over Meta's 2 MB limit.`] : [])];
    const id = randomUUID();
    await writeFile(fileOf(dataDir, id, format), html);
    await keep("any", "done", { problems: checkPlayable(html, market, input), notes }, id);
    return setId;
  }

  // A video's layout is worked out around a frame of the recording, which then plays in the same place.
  let film: { file: string; start: number; frame: Buffer } | null = null, clip: Awaited<ReturnType<typeof readClip>> = null;
  if (moving) {
    const need = recordingNeeded(input), fits = can.recordings.filter((a) => a.duration! >= need), a = input.film.recording ? can.recordings.find((x) => x.id === input.film.recording) : fits[0];
    if (!a) throw new UserError(`The kit has no gameplay recording of ${Math.ceil(need)} seconds or more.`);
    if (input.film.start + need > a.duration!) throw new UserError(`This ad uses ${need.toFixed(1)} seconds of gameplay, and the recording ends before that. Pick ${a.duration! >= need ? `a starting point before ${(Math.floor((a.duration! - need) * 10) / 10).toFixed(1)} seconds` : "a longer recording"}.`);
    if (format === "ugc") {
      clip = await readClip(lib, dataDir, input.ugc.clip);
      if (!clip || clip.partner !== brand.slug) throw new UserError("Pick a creator's clip.");
      if (input.ugc.start + input.ugc.seconds > clip.seconds + 0.05) throw new UserError(`The creator's clip is ${clip.seconds.toFixed(1)} seconds long. Use less of it, or start earlier.`);
    }
    const from = await (await lib.readAsset(a.id))!.local();
    film = { file: from, start: input.film.start, frame: await still(from, input.film.start + 1) };
  }
  const background = can.backgrounds.length || !film ? (await pick(can.backgrounds, input.art.background, "background", true))! : { file: await sharp(film.frame).blur(30).toBuffer() };
  const art = await loadSources({
    logo, background, screen: film ? { file: film.frame } : await pick(can.screens, input.art.screen, "screenshot", false),
    character: moving ? null : await pick(can.characters, input.art.character, "character", false),
    symbols: film || input.art.screen ? [] : await Promise.all(can.symbols.slice(0, 5).map(async (s) => (await pick(can.symbols, s.id, "symbol", true))!)),
    brandLogo: file(logoFile.file), badge: market.badge ? file(market.badge) : null,
  });

  for (const size of input.sizes) {
    const drawing = { input, size, brand, market, art, dataDir };
    if (!film) {
      const { png, drawn } = await composeAd(drawing), id = randomUUID();
      await writeFile(fileOf(dataDir, id, format), png);
      await keep(size, "done", checkDrawn(drawn, market, input), id);
      continue;
    }
    const { file: recording, start } = film, person = clip, id = randomUUID(), { waiting } = line();
    waiting.set(id, 0);
    await keep(size, "making", undefined, id);
    line().last = line().last.then(async () => {
      const out = fileOf(dataDir, id, format);
      try {
        const layers = drawLayers({ ...drawing, input: { ...input, layout: format === "video" && input.film.structure === "panel" ? "panel" : input.layout } });
        const seen = checkDrawn(layers.drawn, market, input);
        const { seconds } = await makeFilm({
          layers, brandLogo: art.brandLogo, background: art.background, out, recording: { file: recording, start }, structure: input.film.structure, sound: input.film.sound,
          ...(person && { creator: { file: person.file, start: input.ugc.start, seconds: input.ugc.seconds, hook: input.ugc.hook ? drawHook(input.ugc.hook, size, layers.bandTop, dataDir, brand.slug) : null } }),
          progress: (p) => { if (!waiting.has(id)) throw new Error("deleted"); waiting.set(id, p); },
        });
        if ((await bandDrift(out, layers, seconds)) > MOST_DRIFT) seen.problems.push("The disclaimer is not the same all the way through the finished video.");
        const kept = await lib.rows("update built_ads set state = 'done', problems = problems || $2::jsonb, notes = notes || $3::jsonb where id = $1 returning id", [id, JSON.stringify(seen.problems), JSON.stringify(seen.notes)]);
        if (!kept.length) await rm(out, { force: true });
      } catch (e) {
        await rm(out, { force: true });
        if (waiting.has(id)) {
          console.error(e);
          await lib.rows("update built_ads set state = 'failed', problems = $2::jsonb where id = $1", [id, JSON.stringify(["This video could not be made. Try another starting point or recording."])]).catch(() => {});
        }
      } finally { waiting.delete(id); }
    });
  }
  return setId;
}
const FORMAT_WORDS: Record<AdFormat, string> = { static: "statics", video: "video", ugc: "UGC", playable: "playables" };
/** Compression alone changes the disclaimer band by 2 to 3 out of 255. */
const MOST_DRIFT = 8;

export async function listBuilt(lib: Library, f: { setId?: string; gameId?: string; approved?: boolean } = {}): Promise<Built[]> {
  return (await lib.rows<Row>(
    `select * from built_ads where ($1::uuid is null or set_id = $1) and ($2::uuid is null or game_id = $2) and (not $3::boolean or approved_at is not null) order by created_at desc, size limit 500`,
    [f.setId ?? null, f.gameId ?? null, f.approved ?? false])).map(toBuilt);
}
const one = async (lib: Library, id: string) => (await lib.rows<Row>("select * from built_ads where id = $1", [id])).map(toBuilt)[0];

/** Rules can change after an ad is built, so they are checked again whenever it is approved or downloaded. */
async function nowBroken(lib: Library, dataDir: string, ad: Built): Promise<string[]> {
  const brand = await readBrand(dataDir, ad.partner);
  if (!brand) return ["This partner is no longer loaded."];
  if (!ad.gameId) return ["This game is no longer in the library."];
  const live = (await liveGames(lib, ad.partner)).get(ad.gameId) ?? [], m = brand.markets.find((x) => x.id === ad.market);
  const clip = ad.format === "ugc" ? await readClip(lib, dataDir, ad.input.ugc.clip) : null;
  if (ad.format === "ugc" && !clip) return ["The creator's clip has been removed from the library, so this ad can no longer be used."];
  const spoken = m && clip?.ai ? checkSpoken(clip.ai, ad.input.headline, ad.input.ugc.hook, m.offer === "never" ? m.name : null).problems : [];
  const changed = m && ad.printed !== printed(m, ad.input) ? ["The partner's disclaimer has changed since this was built. Build it again."] : [];
  return [...new Set([...ad.problems, ...checkInput(ad.input, brand, live, today()).problems, ...spoken, ...changed])];
}

export async function setApproved(lib: Library, dataDir: string, id: string, on: boolean) {
  const ad = await one(lib, id);
  if (!ad) throw new UserError("This ad is gone.");
  if (on && ad.state !== "done") throw new UserError("This ad is not finished.");
  const broken = on ? await nowBroken(lib, dataDir, ad) : [];
  if (broken.length) throw new UserError(`This ad is held back. ${broken.join(" ")}`);
  await lib.rows("update built_ads set approved_at = case when $2 then now() end where id = $1", [id, on]);
}

export async function deleteBuilt(lib: Library, dataDir: string, id: string) {
  const [gone] = await lib.rows<{ format: AdFormat }>("delete from built_ads where id = $1 returning format", [id]);
  line().waiting.delete(id);
  if (gone) await rm(fileOf(dataDir, id, gone.format), { force: true });
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
type Sent = { name: string; mime: string; bytes: number; open: (range?: { start: number; end: number }) => Readable };
const whole = (name: string, mime: string, b: Buffer): Sent => ({ name, mime, bytes: b.length, open: (r) => Readable.from([r ? b.subarray(r.start, r.end + 1) : b]) });
/** The finished ad. Saving it as a file is only for approved ads that still pass every rule. Playables are saved for one ad network. */
export async function builtFile(lib: Library, dataDir: string, id: string, save: boolean, network: string | null = null): Promise<Sent | null> {
  const ad = await one(lib, id);
  if (!ad || ad.state !== "done") return null;
  if (save) {
    if (!ad.approved) throw new UserError("Approve this ad before downloading it.");
    const broken = await nowBroken(lib, dataDir, ad);
    if (broken.length) throw new UserError(`This ad is held back. ${broken.join(" ")}`);
  }
  const file = fileOf(dataDir, id, ad.format), base = [ad.partner, slug(ad.gameTitle), ad.input.places.map(slug).join("_"), ad.format === "static" ? "" : ad.format], date = ad.made.slice(0, 10);
  const named = (parts: string[], ext: string) => `${[...base, ...parts, date].filter(Boolean).join("_")}.${ext}`;
  if (ad.format === "playable") {
    const html = await readFile(file, "utf8");
    if (!save) return whole(named([], "html"), "text/html; charset=utf-8", Buffer.from(forNetwork(html, null, ad.input.links)));
    if (!network || !Object.hasOwn(NETWORKS, network)) throw new UserError("Pick the ad network this is for.");
    const to = network as Network, n = NETWORKS[to];
    if (n.links && !(ad.input.links.ios && ad.input.links.android)) throw new UserError(`${n.name} needs the App Store and Google Play links. Add them under Reuse and build it again.`);
    const page = forNetwork(html, to, ad.input.links);
    if (page.length > n.max * 1e6) throw new UserError(`This playable is ${(page.length / 1e6).toFixed(1)} MB. ${n.name} accepts ${n.max} MB at most.`);
    return n.zip ? whole(named([to], "zip"), "application/zip", await snapchatZip(page, `${slug(ad.gameTitle)}-${id.slice(0, 8)}`)) : whole(named([to], "html"), "text/html; charset=utf-8", Buffer.from(page));
  }
  const s = SIZES[ad.size as SizeId], ext = EXT[ad.format];
  return { name: named([ad.size, `${s.width}x${s.height}`], ext), mime: ext === "mp4" ? "video/mp4" : "image/png", bytes: (await stat(file)).size, open: (range) => createReadStream(file, range) };
}

export const usesStandInFont = (dataDir: string, b: Brand) => !ownFonts(dataDir, b.slug).head && b.fonts.length > 0;
export const isAdFormat = (f: string): f is AdFormat => Object.hasOwn(AD_FORMATS, f);
/** Whether the kit is ready for at least one of the formats that can be built here. */
export const canBuild = (g: Game) => !g.placeholder && g.readiness.some((r) => r.ready && isAdFormat(r.format));
