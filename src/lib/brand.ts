// A brand's record: its look, and what each market's ads must and must not say.
// Lives in the data folder as brands/<slug>/brand.json plus files. Brand files never go in the repository.
import { cp, mkdir, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { UserError } from "./library";

export type Offer = { headline: string; terms: string; note?: string };
export type Example = { file: string; name: string };
export type Market = {
  id: string; name: string; places: string;
  /** "required": every ad carries one of the offers. "never": no offer or reward wording at all. */
  offer: "required" | "never";
  offers: Offer[]; headlines: string[];
  disclaimer: string; callout: string; badge: string; notes: string[]; examples: Example[];
};
export type Brand = {
  slug: string; name: string; updated: string; source: string;
  colors: { name: string; hex: string }[];
  fonts: { use: string; font: string }[];
  logos: { file: string; name: string; on: "dark" | "light" }[];
  rules: string[]; open: string[];
  /** How one kind of ad is built: statics, motion, playables. */
  guides: { title: string; points: string[]; examples: Example[] }[];
  safeZones: { where: string; size: string; top: number; right: number; bottom: number; left: number }[];
  markets: Market[];
};

const BANNED = /\brewards?\b|\brewarding\b|\bbonus(?:es)?\b|\bfree\b|\b(?<!can )offers?\b|\bpromos?\b|\bpromotions?\b|\bpromo codes?\b|\bdeposits?\b|\bcash ?back\b|\bcredits?\b|\b[\d,]+ spins?\b|[$£€]\s?\d[\d,.]*/gi;
/** Reward or offer wording in a line of ad copy. "What we can offer" is a verb, so it passes. */
export const bannedWords = (text: string): string[] => [...new Set(text.replace(/\s+/g, " ").match(BANNED)?.map((w) => w.toLowerCase()) ?? [])];

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/, FILE = /^[\w][\w .()&-]*\.(png|jpe?g|webp|svg|pdf|mp4)$/i;
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const texts = (v: unknown) => list(v).map(text).filter(Boolean);
const file = (v: unknown) => {
  if (!FILE.test(text(v))) throw new UserError(`"${String(v)}" is not a usable file name.`);
  return text(v);
};
const examples = (v: unknown): Example[] => list(v).map((e) => ({ file: file(e?.file), name: text(e?.name) }));

function market(m: any): Market {
  const name = text(m?.name);
  if (!name) throw new UserError("Every market needs a name.");
  if (m.offer !== "required" && m.offer !== "never") throw new UserError(`Say whether ${name} ads need an offer: "required" or "never".`);
  const offers = list(m.offers).map((o) => ({ headline: text(o?.headline), terms: text(o?.terms), note: text(o?.note) || undefined }));
  const headlines = texts(m.headlines), disclaimer = text(m.disclaimer);
  if (m.offer === "required") {
    if (!offers.length) throw new UserError(`${name} ads always need an offer. Add at least one.`);
    for (const o of offers) if (!o.headline || !o.terms) throw new UserError(`Every ${name} offer needs a headline and its own terms.`);
  } else {
    if (offers.length) throw new UserError(`${name} ads can never have an offer.`);
    for (const h of headlines) if (bannedWords(h).length) throw new UserError(`${name} ads can't use reward or offer wording: "${bannedWords(h).join('", "')}" in "${h}".`);
    if (!disclaimer) throw new UserError(`${name} needs a disclaimer.`);
  }
  return {
    id: text(m.id) || name.toLowerCase(), name, places: text(m.places), offer: m.offer, offers, headlines, disclaimer,
    callout: text(m.callout), badge: m.badge ? file(m.badge) : "", notes: texts(m.notes),
    examples: examples(m.examples),
  };
}

export function parseBrand(b: any): Brand {
  if (!SLUG.test(text(b?.slug)) || !text(b?.name)) throw new UserError("A brand needs a name and a slug such as my-casino.");
  return {
    slug: text(b.slug), name: text(b.name), updated: text(b.updated), source: text(b.source),
    colors: list(b.colors).map((c) => {
      if (!/^#[0-9a-f]{6}$/i.test(text(c?.hex))) throw new UserError(`"${String(c?.hex)}" is not a color such as #A71E40.`);
      return { name: text(c.name), hex: text(c.hex).toUpperCase() };
    }),
    fonts: list(b.fonts).map((f) => ({ use: text(f?.use), font: text(f?.font) })),
    logos: list(b.logos).map((l) => ({ file: file(l?.file), name: text(l?.name), on: l?.on === "light" ? "light" as const : "dark" as const })),
    rules: texts(b.rules), open: texts(b.open),
    guides: list(b.guides).map((g) => {
      if (!text(g?.title)) throw new UserError("Every guide needs a title.");
      return { title: text(g.title), points: texts(g.points), examples: examples(g.examples) };
    }),
    safeZones: list(b.safeZones).map((z) => ({ where: text(z?.where), size: text(z?.size), top: Number(z?.top) || 0, right: Number(z?.right) || 0, bottom: Number(z?.bottom) || 0, left: Number(z?.left) || 0 })),
    markets: list(b.markets).map(market),
  };
}

const filesOf = (b: Brand) => new Set([...b.logos.map((l) => l.file), ...b.markets.flatMap((m) => [m.badge, ...m.examples.map((e) => e.file)]), ...b.guides.flatMap((g) => g.examples.map((e) => e.file))].filter(Boolean));

export async function readBrand(dataDir: string, slug: string): Promise<Brand | null> {
  if (!SLUG.test(slug)) return null;
  const json = await readFile(path.join(dataDir, "brands", slug, "brand.json"), "utf8").catch(() => null);
  return json === null ? null : parseBrand(JSON.parse(json));
}

export async function listBrands(dataDir: string): Promise<Brand[]> {
  const names = await readdir(path.join(dataDir, "brands")).catch(() => [] as string[]);
  return (await Promise.all(names.sort().map((n) => readBrand(dataDir, n)))).filter((b) => b !== null);
}

/** Only files the record names are ever served. */
export async function brandFile(dataDir: string, slug: string, name: string): Promise<string | null> {
  const b = await readBrand(dataDir, slug);
  return b && filesOf(b).has(name) ? path.join(dataDir, "brands", slug, name) : null;
}

/** Checks a folder holding brand.json and its files, then puts it in the data folder in place of the old one. */
export async function saveBrand(from: string, dataDir: string): Promise<Brand> {
  const b = parseBrand(JSON.parse(await readFile(path.join(from, "brand.json"), "utf8")));
  const files = [...filesOf(b)];
  const missing = (await Promise.all(files.map(async (f) => ((await stat(path.join(from, f)).catch(() => null))?.isFile() ? null : f)))).filter(Boolean);
  if (missing.length) throw new UserError(`These files are missing from the folder: ${missing.join(", ")}`);
  const to = path.join(dataDir, "brands", b.slug), next = `${path.join(dataDir, "brands", ".next-")}${b.slug}`;
  await rm(next, { recursive: true, force: true });
  await mkdir(next, { recursive: true });
  for (const f of ["brand.json", ...files]) await cp(path.join(from, f), path.join(next, f));
  await rm(to, { recursive: true, force: true });
  await rename(next, to);
  return b;
}
