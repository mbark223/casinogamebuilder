// Finished ads, by partner. Lives in the data folder as ads/<partner>/ads.json plus small previews.
// Full files stay where they were made: every ad links there. Ads never go in the repository.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { UserError } from "./library";

export const AD_FORMATS = { static: "Static", video: "Video", playable: "Playable", banner: "Animated banner" } as const;
export type AdFormat = keyof typeof AD_FORMATS;
export type Ad = {
  id: string; name: string; campaign: string; made: string; games: string[];
  /** A market id from the partner's brand record, or "" when nothing says which. */
  market: string;
  format: AdFormat; place: string; width: number; height: number; seconds: number;
  still: string; clip: string; link: string; warning: string;
};
export type Described = Pick<Ad, "games" | "market" | "format" | "place" | "width" | "height">;

const MARKETS: [string, RegExp][] = [
  ["on", /^(on|ont|ontario)$/i], ["ab", /^(ab|alberta)$/i], ["us", /^(us|usa|nj|mi|pa|wv)$/i],
];
const US_OFFER = /deposit\W*match|bonus\W*(spins|match)|\$[\d,]+ (deposit|sign)/i;
const words = (s: string) => s.replace(/onuac/gi, "on uac").replace(/\b(all but|no|not) (on|ab|wv|nj|mi|pa|us)\b/gi, "").split(/[^a-z0-9]+/i);
/** "on" is also an English word, so in lower case it only counts straight after a name's prefix, as in acme_cas_on_. */
function marketIn(s: string, name = false): string {
  const w = words(s);
  const found = MARKETS.filter(([, re]) => w.some((x, i) => re.test(x) && (x !== "on" || (name && i > 0 && i < 3 && /_on_/.test(s))))).map(([id]) => id);
  return found.length === 1 ? found[0] : "";
}
const RATIOS: Record<string, [number, number]> = { "9x16": [1080, 1920], "1x1": [1080, 1080], "16x9": [1920, 1080], "4x5": [1080, 1350] };

function gamesIn(campaign: string): string[] {
  const s = campaign.replace(/\s+/g, " ");
  const said = /\bgames?\b[^(:–-]*\(([^)]+)\)/i.exec(s)?.[1] ?? /\b(?:single|dual|triple) game\b\s*(?:[-–:]\s*)([^(]+)/i.exec(s)?.[1] ?? /\((?!week|v\d|paid)([^)]+)\)/i.exec(s)?.[1];
  if (!said || /^(no|new|r\d)\b/i.test(said)) return [];
  return said.split(/\s+x\s+|\s*[&/,]\s+/i).map((g) => g.trim()).filter(Boolean);
}

/** What a finished ad's folders and file name say about it. The first folder is the campaign. */
export function describeAd(p: string[], type: string, width: number, height: number): Described {
  const name = p.at(-1)!, campaign = p[0], subs = p.slice(1, -1);
  let market = "";
  for (const s of [...subs].reverse()) market ||= marketIn(s);
  market ||= marketIn(name, true) || marketIn(campaign) || (US_OFFER.test(name) ? "us" : "");
  if (!width || !height) {
    const px = /(\d{3,4})x(\d{2,4})(?!\d)/i.exec(name), ratio = Object.keys(RATIOS).find((r) => name.toLowerCase().includes(r));
    [width, height] = px ? [Number(px[1]), Number(px[2])] : ratio ? RATIOS[ratio] : [0, 0];
  }
  const format: AdFormat = /playable/i.test(p.join("/")) ? "playable" : type === "image/gif" ? "banner" : type.startsWith("video/") ? "video" : "static";
  const place = /(^|[_ ])tt([_ ]|$)|tiktok/i.test(name) ? "TikTok" : /snap/i.test(p.join("/")) || (width === 360 && height === 600) ? "Snapchat" : "";
  return { games: gamesIn(campaign), market, format, place, width, height };
}

const plain = (s: string) => s.replace(/[™®©℠'’`]/g, "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const sameGame = (a: string, b: string) => plain(a) === plain(b);

export type AdFilter = { game?: string; market?: string; format?: string };
/** "none" finds the ads that name no game, or no market. */
export const filterAds = (ads: Ad[], f: AdFilter) => ads.filter((a) =>
  (!f.game || (f.game === "none" ? !a.games.length : a.games.some((g) => sameGame(g, f.game!))))
  && (!f.market || a.market === (f.market === "none" ? "" : f.market)) && (!f.format || a.format === f.format));

export type Campaign = { campaign: string; made: string; ads: Ad[] };
export function groupAds(ads: Ad[]): Campaign[] {
  const by = new Map<string, Campaign>();
  for (const a of ads) {
    const c = by.get(a.campaign) ?? { campaign: a.campaign, made: a.made, ads: [] };
    c.ads.push(a);
    if (a.made > c.made) c.made = a.made;
    by.set(a.campaign, c);
  }
  return [...by.values()].sort((a, b) => b.made.localeCompare(a.made));
}

export function countBy(ads: Ad[], of: (a: Ad) => string[]): [string, number][] {
  const n = new Map<string, number>();
  for (const a of ads) for (const k of of(a)) n.set(k, (n.get(k) ?? 0) + 1);
  return [...n].sort(([a], [b]) => a.localeCompare(b));
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/, PREVIEW = /^[\w-]+\.(webp|mp4)$/;
const folder = (dataDir: string, partner: string) => path.join(dataDir, "ads", partner);

export function parseAds(v: unknown): Ad[] {
  if (!Array.isArray(v)) throw new UserError("The ads list is not a list.");
  for (const a of v) {
    if (!/^https:\/\//.test(a?.link)) throw new UserError(`The link for "${a?.name}" is not a web address.`);
    if (!(a.format in AD_FORMATS)) throw new UserError(`"${a.format}" is not an ad format.`);
  }
  return v;
}

export async function listAds(dataDir: string, partner: string): Promise<Ad[]> {
  if (!SLUG.test(partner)) return [];
  const json = await readFile(path.join(folder(dataDir, partner), "ads.json"), "utf8").catch(() => null);
  return json === null ? [] : parseAds(JSON.parse(json));
}

export async function saveAds(dataDir: string, partner: string, ads: Ad[]): Promise<void> {
  if (!SLUG.test(partner)) throw new UserError("A partner needs a slug such as my-casino.");
  const dir = folder(dataDir, partner);
  await mkdir(path.join(dir, "previews"), { recursive: true });
  await writeFile(path.join(dir, "ads.next.json"), JSON.stringify(parseAds(ads)));
  await rename(path.join(dir, "ads.next.json"), path.join(dir, "ads.json"));
}

export const adFile = (dataDir: string, partner: string, file: string): string | null =>
  SLUG.test(partner) && PREVIEW.test(file) ? path.join(folder(dataDir, partner), "previews", file) : null;
