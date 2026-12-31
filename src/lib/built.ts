// Where each partner's games are live, and the ads built here. Kept apart from games and kits, which know nothing about partners.
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { checkDrawn, checkInput, SIZES, termsFor, type AdInput, type SizeId } from "./ad-rules";
import { readBrand, type Brand, type Market } from "./brand";
import { composeAd, loadSources, ownFonts, type Picture } from "./compose";
import { UserError, type Asset, type Game, type Library } from "./library";

export type Built = {
  id: string; setId: string; partner: string; gameId: string | null; gameTitle: string; market: string; size: SizeId;
  input: AdInput; /** The small print on it. */ printed: string; problems: string[]; notes: string[]; approved: boolean; made: string;
};
type Row = { id: string; set_id: string; partner: string; game_id: string | null; game_title: string; market: string; size: SizeId; input: AdInput; printed: string; problems: string[]; notes: string[]; approved_at: Date | null; created_at: Date };
const toBuilt = (r: Row): Built => ({ id: r.id, setId: r.set_id, partner: r.partner, gameId: r.game_id, gameTitle: r.game_title, market: r.market, size: r.size, input: r.input, printed: r.printed, problems: r.problems, notes: r.notes, approved: !!r.approved_at, made: new Date(r.created_at).toISOString() });
const fileOf = (dataDir: string, id: string) => path.join(dataDir, "built", `${id}.png`);

/** Game id to the places it is live in, as someone ticked them by hand. */
export async function liveGames(lib: Library, partner: string): Promise<Map<string, string[]>> {
  const rows = await lib.rows<{ game_id: string; place: string }>("select game_id, place from live_games where partner = $1 order by place", [partner]);
  return new Map([...Map.groupBy(rows, (r) => r.game_id)].map(([id, r]) => [id, r.map((x) => x.place)]));
}
export async function setLive(lib: Library, partner: string, gameId: string, place: string, on: boolean) {
  if (on) await lib.rows("insert into live_games (partner, game_id, place) select $1, id, $3 from games where id = $2 on conflict do nothing", [partner, gameId, place]);
  else await lib.rows("delete from live_games where partner = $1 and game_id = $2 and place = $3", [partner, gameId, place]);
}

type Choice = { logos: Asset[]; backgrounds: Asset[]; screens: Asset[]; characters: Asset[]; symbols: Asset[] };
const area = (a: Asset) => (a.width ?? 0) * (a.height ?? 0);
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
  };
}

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.replace(/\r/g, "").slice(0, max).trim() : "");
const day = (v: unknown) => (/^\d{4}-\d\d-\d\d$/.test(str(v)) ? str(v) : "");
export function parseInput(b: any): AdInput {
  const strings = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x)).filter(Boolean))] : []);
  const sizes = strings(b?.sizes).filter((s): s is SizeId => Object.hasOwn(SIZES, s));
  if (!sizes.length) throw new UserError("Pick at least one size.");
  return {
    partner: str(b.partner), gameId: str(b.gameId), market: str(b.market), places: strings(b.places),
    headline: str(b.headline), lines: str(b.lines, 400), terms: str(b.terms, 3000), code: str(b.code, 30), cta: str(b.cta, 40), starts: day(b.starts), ends: day(b.ends),
    sizes, layout: b.layout === "side" || b.layout === "panel" ? b.layout : "auto",
    art: { logo: str(b.art?.logo), background: str(b.art?.background), screen: str(b.art?.screen), character: str(b.art?.character) },
  };
}

async function bytes(open: () => Readable): Promise<Buffer> {
  const all: Buffer[] = [];
  for await (const part of open()) all.push(part as Buffer);
  return Buffer.concat(all);
}

const printed = (m: Market, input: AdInput) => [termsFor(m, input), m.callout].join("\n");
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/** Draws every size, checks each one, and keeps them all. The ones with problems are held back. */
export async function buildAds(lib: Library, dataDir: string, input: AdInput): Promise<string> {
  const brand = await readBrand(dataDir, input.partner), market = brand?.markets.find((m) => m.id === input.market);
  if (!brand || !market) throw new UserError("Pick a partner and a market.");
  const game = await lib.gameById(input.gameId);
  if (!game) throw new UserError("This game is no longer in the library.");
  if (game.placeholder) throw new UserError("This is a placeholder kit. Ads can only use real kits.");
  const ready = game.readiness.find((r) => r.format === "static")!;
  if (!ready.ready) throw new UserError(`This kit is not ready for statics. It needs ${ready.missing.join(", ")}.`);

  const can = artFor(game.assets);
  const pick = async (from: Asset[], id: string, what: string, needed: boolean): Promise<Picture | null> => {
    if (!id && !needed) return null;
    const a = id ? from.find((x) => x.id === id) : from[0];
    if (!a) throw new UserError(`The kit has no ${what} that can be used here.`);
    return { file: await bytes((await lib.readAsset(a.id))!.open) };
  };
  const logoFile = brand.logos.find((l) => l.on === "dark" && !l.file.endsWith(".svg")) ?? brand.logos.find((l) => l.on === "dark");
  if (!logoFile) throw new UserError(`${brand.name} has no logo for dark backgrounds.`);
  const file = (name: string) => ({ file: path.join(dataDir, "brands", brand.slug, name) });
  const art = await loadSources({
    logo: (await pick(can.logos, input.art.logo, "transparent logo", true))!, background: (await pick(can.backgrounds, input.art.background, "background", true))!,
    screen: await pick(can.screens, input.art.screen, "screenshot", false), character: await pick(can.characters, input.art.character, "character", false),
    symbols: input.art.screen ? [] : await Promise.all(can.symbols.slice(0, 5).map(async (s) => (await pick(can.symbols, s.id, "symbol", true))!)),
    brandLogo: file(logoFile.file), badge: market.badge ? file(market.badge) : null,
  });

  const words = checkInput(input, brand, (await liveGames(lib, brand.slug)).get(game.id) ?? [], today());
  const setId = randomUUID();
  await mkdir(path.join(dataDir, "built"), { recursive: true });
  for (const size of input.sizes) {
    const { png, drawn } = await composeAd({ input, size, brand, market, art, dataDir }), seen = checkDrawn(drawn, market, input), id = randomUUID();
    await writeFile(fileOf(dataDir, id), png);
    await lib.rows(
      `insert into built_ads (id, set_id, partner, game_id, game_title, market, size, input, problems, notes, printed) values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11)`,
      [id, setId, brand.slug, game.id, game.title, market.id, size, JSON.stringify(input), JSON.stringify([...words.problems, ...seen.problems]), JSON.stringify([...words.notes, ...seen.notes]), printed(market, input)]);
  }
  return setId;
}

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
  const changed = m && ad.printed !== printed(m, ad.input) ? ["The partner's disclaimer has changed since this was built. Build it again."] : [];
  return [...new Set([...ad.problems, ...checkInput(ad.input, brand, live, today()).problems, ...changed])];
}

export async function setApproved(lib: Library, dataDir: string, id: string, on: boolean) {
  const ad = await one(lib, id);
  if (!ad) throw new UserError("This ad is gone.");
  const broken = on ? await nowBroken(lib, dataDir, ad) : [];
  if (broken.length) throw new UserError(`This ad is held back. ${broken.join(" ")}`);
  await lib.rows("update built_ads set approved_at = case when $2 then now() end where id = $1", [id, on]);
}

export async function deleteBuilt(lib: Library, dataDir: string, id: string) {
  await lib.rows("delete from built_ads where id = $1", [id]);
  await rm(fileOf(dataDir, id), { force: true });
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** The picture. Saving it as a file is only for approved ads that still pass every rule. */
export async function builtFile(lib: Library, dataDir: string, id: string, save: boolean): Promise<{ name: string; open: () => Readable } | null> {
  const ad = await one(lib, id);
  if (!ad) return null;
  if (save) {
    if (!ad.approved) throw new UserError("Approve this ad before downloading it.");
    const broken = await nowBroken(lib, dataDir, ad);
    if (broken.length) throw new UserError(`This ad is held back. ${broken.join(" ")}`);
  }
  const s = SIZES[ad.size];
  return { name: `${[ad.partner, slug(ad.gameTitle), ad.input.places.map(slug).join("_"), ad.size, `${s.width}x${s.height}`, ad.made.slice(0, 10)].join("_")}.png`, open: () => createReadStream(fileOf(dataDir, id)) };
}

export const usesStandInFont = (dataDir: string, b: Brand) => !ownFonts(dataDir, b.slug).head && b.fonts.length > 0;
export const canBuild = (g: Game) => !g.placeholder && !!g.readiness.find((r) => r.format === "static")?.ready;
