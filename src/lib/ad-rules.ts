// What a built ad must and must not say. Pure checks, so they are easy to test and to read.
// An ad with any problem is held back: it can't be approved or downloaded.
import { bannedWords } from "./banned";
import type { Brand, Market } from "./brand";

export const SIZES = {
  square: { name: "Square", where: "Feeds", width: 1080, height: 1080 },
  portrait: { name: "Portrait", where: "Feeds", width: 1200, height: 1500 },
  story: { name: "Story", where: "Meta stories and reels", width: 1080, height: 1920 },
  tiktok: { name: "TikTok", where: "TikTok", width: 1080, height: 1920 },
  landscape: { name: "Landscape", where: "Feeds and display", width: 1200, height: 628 },
} as const;
export type SizeId = keyof typeof SIZES;
export type Layout = "side" | "panel";

export type AdInput = {
  partner: string; gameId: string; market: string;
  /** Where the ad will run: some of the market's states or provinces. */
  places: string[];
  headline: string;
  /** The headline as it is broken into lines. "-text-" is a small line between rules, "*text*" is in the accent color. */
  lines: string;
  terms: string; code: string; cta: string;
  /** Dates as 2027-01-31, or "". */
  starts: string; ends: string;
  sizes: SizeId[]; layout: Layout | "auto";
  /** Ids of files in the game's kit. An empty screen shows the game's symbols instead of a phone. */
  art: { logo: string; background: string; screen: string; character: string };
};

/** What the picture really holds, written down as it is drawn. */
export type Drawn = {
  width: number; height: number; layout: Layout;
  texts: { role: "headline" | "code" | "cta" | "terms" | "help"; text: string; px: number; left: number; right: number; bottom: number }[];
  images: string[];
  /** Where text has to stop, in pixels from the top and the right edge. */
  limits: { bottom: number; right: number };
  /** How many times the kit file had to be enlarged. */
  enlarged: { what: string; times: number }[];
};
export type Verdict = { problems: string[]; notes: string[] };

/** Below this, small print is hard to read on a phone. The partner's own statics use about 17 px. */
export const MIN_TERMS_PX = 14, MIN_HELP_PX = 22;
const STATES: Record<string, string> = { Michigan: "MI", "New Jersey": "NJ", Pennsylvania: "PA", "West Virginia": "WV" };

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const letters = (s: string) => squash(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const and = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

export const placesOf = (m: Market) => (m.places || m.name).split(",").map((p) => p.trim()).filter(Boolean);
export const plainLines = (lines: string) => lines.split("\n").map((l) => l.trim().replace(/^([-*])(.+)\1$/, "$2").trim()).filter(Boolean);

/** The small print that has to be on the ad: an offer's own terms, or the market's fixed disclaimer. */
export const termsFor = (m: Market, input: Pick<AdInput, "terms">) => squash(m.offer === "required" ? input.terms : m.disclaimer);

const KINDS: [string, RegExp][] = [["spins", /\bspins?\b/i], ["a match", /\bmatch\b/i], ["credits", /\bcredits?\b/i], ["cash back", /\bcash ?back\b/i]];
const REQUIRED: [string, RegExp][] = [
  ["the 21+ age limit", /\b21\s?\+|\b21 (?:or older|and over|years)/i],
  ["the 1-800-GAMBLER help line", /1-800-GAMBLER/i],
  ["\"Void where prohibited\"", /void where prohibited/i],
  ["where to find the full terms", /full terms/i],
];
const isOffer = (s: string) => bannedWords(s).length > 0 || /\bmatch\b|\d\s?%/i.test(s);

/** Everything that can be judged from the words, the dates and where the game is live. */
export function checkInput(input: AdInput, brand: Brand, live: string[], today: string): Verdict {
  const problems: string[] = [], notes: string[] = [];
  const m = brand.markets.find((x) => x.id === input.market);
  if (!m) return { problems: ["Pick a market."], notes };

  if (!input.places.length) problems.push(`Pick where in ${m.name} the ad will run.`);
  const dark = input.places.filter((p) => !live.includes(p));
  if (dark.length) problems.push(`${brand.name} does not have this game marked as live in ${and(dark)}.`);
  const foreign = input.places.filter((p) => !placesOf(m).includes(p));
  if (foreign.length) problems.push(`${and(foreign)} is not part of ${m.name}.`);

  const copy = [input.headline, input.lines, input.cta, input.code].join(" ");
  if (!squash(input.headline)) problems.push("Add a headline.");
  if (letters(plainLines(input.lines).join(" ")) !== letters(input.headline)) problems.push("The line breaks no longer match the headline.");
  const odd = [...new Set((copy + input.terms).match(/[^\n\x20-\x7e\u00a0-\u00ff‘’“”–—•™…€]/gu) ?? [])];
  if (odd.length) problems.push(`These characters can't be set in the ad font: ${odd.join(" ")}`);

  if (m.offer === "never") {
    const words = bannedWords(copy);
    if (/\bmatch\b/i.test(copy)) words.push("match");
    if (words.length) problems.push(`${m.name} ads can never use offer or reward wording: ${and(words.map((w) => `"${w}"`))}.`);
    if (squash(input.code)) problems.push(`${m.name} ads can't have a promo code.`);
    if (/favorite/i.test(copy)) problems.push("Use the Canadian spelling: favourite.");
  } else {
    if (!isOffer(input.headline)) problems.push(`${m.name} ads always need an offer in the headline.`);
    const terms = squash(input.terms), saved = m.offers.some((o) => letters(o.headline) === letters(input.headline) && squash(o.terms) === terms);
    if (!terms) problems.push("Add the terms for this offer.");
    else if (!saved) {
      for (const [what, re] of REQUIRED) if (!re.test(terms)) problems.push(`The terms leave out ${what}.`);
      const unnamed = input.places.filter((p) => STATES[p] && !new RegExp(`\\b(?:${STATES[p]}|${p})\\b`).test(terms));
      if (unnamed.length) problems.push(`The terms do not name ${and(unnamed)}.`);
      const kinds = KINDS.filter(([, re]) => re.test(input.headline) && !re.test(terms)).map(([k]) => k);
      if (kinds.length) problems.push(`The headline promises ${and(kinds)}, but the terms never mention it. These may be the terms of another offer.`);
      const amounts = [...new Set(input.headline.match(/\$?\d[\d,.]*\d%?|\$?\d%?/g) ?? [])].filter((n) => !terms.includes(n));
      if (amounts.length) notes.push(`${and(amounts)} is in the headline but not in the terms. Check that the terms add up to it.`);
      notes.push("This offer is not one of the saved offers, so check its terms against the approved ones.");
    }
  }

  if (input.starts && input.ends && input.ends < input.starts) problems.push("The end date is before the start date.");
  if (input.ends && input.ends < today) problems.push("The end date has passed.");
  return { problems, notes };
}

/** Everything that can only be judged once the picture is drawn. */
export function checkDrawn(drawn: Drawn, m: Market, input: AdInput): Verdict {
  const problems: string[] = [], notes: string[] = [];
  const shown = (role: string) => letters(drawn.texts.filter((t) => t.role === role).map((t) => t.text).join(" "));
  const terms = termsFor(m, input);
  if (!terms || shown("terms") !== letters(terms)) problems.push("The full disclaimer does not fit on this size.");
  if (m.callout && shown("help") !== letters(m.callout)) problems.push("The help line does not fit on this size.");
  if (shown("headline") !== letters(input.headline)) problems.push("The full headline is not on the ad.");
  if (m.badge && !drawn.images.includes("badge")) problems.push(`The ${m.name} regulator logo is missing.`);
  for (const what of ["brand logo", "game logo"]) if (!drawn.images.includes(what)) problems.push(`The ${what} is missing.`);
  if (drawn.texts.some((t) => t.role === "terms" && t.px < MIN_TERMS_PX)) problems.push(`The disclaimer is smaller than ${MIN_TERMS_PX} px. Shorten the terms or drop this size.`);
  if (drawn.texts.some((t) => t.role === "help" && t.px < MIN_HELP_PX)) problems.push(`The help line is smaller than ${MIN_HELP_PX} px.`);
  if (drawn.texts.some((t) => t.left < 0 || t.right > drawn.limits.right + 1 || t.bottom > drawn.limits.bottom + 1)) problems.push("Some text runs into the area that the app covers, or off the edge.");
  for (const e of drawn.enlarged) if (e.times > 1.5) notes.push(`The ${e.what} is ${e.times.toFixed(1)} times its real size, so it may look soft.`);
  return { problems, notes };
}

const SMALL = /^over your( first)?$/i;
/** Breaks a headline into lines the way the partner's statics do: numbers alone, short even lines, one word in the accent color. */
export function breakLines(headline: string, accents: string[] = []): string {
  const out: string[] = [], isAccent = (w: string) => accents.some((a) => letters(a) === letters(w));
  for (const sentence of squash(headline).split(/(?<=[.!?])\s+/)) {
    let words = sentence.replace(/\.$/, "").split(" ").filter(Boolean);
    if (!words.length) continue;
    if (/^\$?\d[\d,.]*%?$/.test(words[0]) && words.length > 1) out.push(words.shift()!);
    const over = words.findIndex((w, i) => SMALL.test(words.slice(i, i + 3).join(" ")));
    const at = words.length > 2 ? words.findIndex(isAccent) : -1;
    if (over >= 0) out.push(...even(words.slice(0, over)), `-${words.slice(over, over + 3).join(" ")}-`, ...even(words.slice(over + 3)));
    else if (at >= 0) out.push(...even(words.slice(0, at)), `*${words[at]}*`, ...even(words.slice(at + 1)));
    else out.push(...even(words));
  }
  return out.join("\n");
}
/** Splits words into lines of at most about 15 letters, as equal in length as they can be. */
function even(words: string[]): string[] {
  if (!words.length) return [];
  const total = words.join(" ").length, count = Math.max(1, Math.ceil(total / 15)), aim = total / count;
  const best: { cost: number; lines: string[] }[] = [{ cost: 0, lines: [] }];
  for (let end = 1; end <= words.length; end++) {
    for (let start = 0; start < end; start++) {
      const line = words.slice(start, end).join(" "), cost = best[start].cost + (line.length - aim) ** 2 + (line.length > 17 && end - start > 1 ? 500 : 0);
      if (!best[end] || cost < best[end].cost) best[end] = { cost, lines: [...best[start].lines, line] };
    }
  }
  return best[words.length].lines;
}
