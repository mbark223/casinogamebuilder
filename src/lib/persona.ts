// AI creators: people who do not exist, made on fal, saying words that someone wrote and that were checked first.
// Safe to load in the browser.
import { bannedWords } from "./banned";

export type AiModel = { id: string; name: string; note: string; maker: "seedance" | "minimax"; resolution: string; seconds: { min: number; max: number }; /** Dollars a second on fal's price list, used when fal's price check can't answer for this model. */ rate?: number };
/** Checked against fal's own pages on 2026-12-31. The first is the default. */
export const AI_MODELS: AiModel[] = [
  { id: "bytedance/seedance-2.5/us/text-to-video", name: "Seedance 2.5", note: "for final ads", maker: "seedance", resolution: "720p", seconds: { min: 4, max: 15 } },
  { id: "minimax/h3-max/text-to-video", name: "H3 Max", note: "for trying out scripts", maker: "minimax", resolution: "768P", seconds: { min: 4, max: 14 }, rate: 0.08 },
];
export const AGES = ["early thirties", "forties", "fifties", "sixties"] as const;
export const PLACES = [
  { id: "sofa", name: "On the sofa at home", text: "sitting on a sofa in a lived-in living room, a lamp on behind them" },
  { id: "kitchen", name: "In the kitchen", text: "standing in an ordinary home kitchen in daylight" },
  { id: "porch", name: "On the porch", text: "sitting on a front porch in soft evening light" },
  { id: "walk", name: "Out for a walk", text: "walking slowly along a quiet neighborhood street in daylight" },
] as const;
// None of these may look like the person has just won: that would be a claim too.
export const MOODS = [
  { id: "calm", name: "Relaxed", text: "relaxed and friendly, like talking to a neighbor" },
  { id: "bright", name: "Upbeat", text: "warm and upbeat, with a natural smile, never shouting" },
  { id: "dry", name: "Dry and funny", text: "dry and lightly amused, with small pauses" },
  { id: "excited", name: "Excited", text: "excited, like sharing good news with a friend, with bright eyes and a quick pace, never screaming" },
  { id: "surprised", name: "Surprised", text: "pleasantly surprised, eyebrows up, as if they only just heard about this" },
  { id: "curious", name: "Curious", text: "curious and interested, leaning in a little, head slightly tilted" },
  { id: "playful", name: "Playful", text: "playful and teasing, with a grin and a raised eyebrow" },
  { id: "laughing", name: "Laughing", text: "amused, holding back a laugh and chuckling lightly between phrases" },
  { id: "secret", name: "Sharing a secret", text: "hushed and conspiratorial, close to the phone, with a small knowing smile" },
  { id: "confident", name: "Confident", text: "confident and direct, steady eye contact, unhurried" },
  { id: "warm", name: "Warm and sincere", text: "warm and sincere, soft voice, a gentle smile" },
  { id: "serious", name: "Serious", text: "serious and matter-of-fact, level voice, hardly any smile" },
] as const;
export const MAX_LOOK = 160, MAX_SCRIPT = 400, WORDS_A_SECOND = 2.6;
/** The ad itself doesn't say so, so whoever uploads it has to. */
export const AI_REMINDER = "The ad doesn't say that this person is AI-generated, so switch on the ad platform's own AI label when you upload it.";

export type Persona = { look: string; age: (typeof AGES)[number]; place: (typeof PLACES)[number]["id"]; mood: (typeof MOODS)[number]["id"]; script: string; seconds: number; model: string };

const words = (s: string) => s.toLowerCase().replace(/[’']/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];
export const wordsThatFit = (seconds: number) => Math.floor(seconds * WORDS_A_SECOND);

/** What an invented person may never say, in any market. In the US a made-up customer's story is a fake testimonial (16 CFR 465). */
export function checkClaims(text: string): string[] {
  const t = text.replace(/’/g, "'"), problems: string[] = [];
  const self = [...new Set(t.match(/\b(?:I(?:'(?:m|ve|d|ll))?|[Mm]e|[Mm]y|[Mm]ine|[Mm]yself)\b/g) ?? [])];
  if (self.length) problems.push(`An AI person has never played, so it can't talk about itself. Leave out ${self.map((w) => `"${w}"`).join(", ")}.`);
  const promise = t.match(/\b(?:won|winners?|guarante\w+|risk[- ]?free|easy money|free money|get rich|(?:can't|cannot) lose|sure thing|make money|extra income|pay (?:the|your) (?:bills|rent))\b/gi);
  if (promise) problems.push(`Nobody in an ad may promise or claim winnings: ${[...new Set(promise)].map((w) => `"${w}"`).join(", ")}.`);
  return problems;
}
/** Words are paid for once they are filmed, so all of this runs before the clip is started. */
export function checkScript(script: string, seconds: number, neverOffers: string | null): string[] {
  const n = words(script).length, problems: string[] = [];
  if (n < 4) problems.push("Write what the creator says.");
  if (n > wordsThatFit(seconds)) problems.push(`That is ${n} words. About ${wordsThatFit(seconds)} fit in ${seconds} seconds.`);
  if (/["“”[\]{}<>]/.test(script)) problems.push("Leave out quotation marks and brackets. Write only the spoken words.");
  if (neverOffers && offerWords(script).length) problems.push(`${neverOffers} ads can never use offer or reward wording: ${offerWords(script).map((w) => `"${w}"`).join(", ")}.`);
  return [...problems, ...checkClaims(script)];
}
/** Spoken words also give offers as plain numbers: "two hundred spins". */
const offerWords = (s: string) => [...new Set([...bannedWords(s), ...(s.toLowerCase().match(/\bmatch\b|\b\w+ (?:hundred|thousand|dollars?|bucks)\b|\bextra spins?\b/g) ?? [])])];

export function checkLook(look: string): string[] {
  const young = look.match(/\b(?:teen\w*|child\w*|kids?|girls?|boys?|bab(?:y|ies)|minor|school\w*|students?|college|freshman|young\w*|youth\w*|(?:1\d|2[0-4])(?:[- ]?(?:years?|yo|y\/o)\b)?|twent(?:y|ies))\b/i)?.[0];
  const real = look.match(/\b(?:looks? like|lookalike|resembl\w+|celebrit\w+|famous|actor|actress|in the style of|same as|influencer)\b/i)?.[0];
  return [...(young ? [`The creator has to be clearly over 30, so leave out "${young}".`] : []), ...(real ? [`Describe someone who doesn't exist. Leave out "${real}".`] : [])];
}

export function buildCreatorPrompt(p: Persona): string {
  const place = PLACES.find((x) => x.id === p.place)!, mood = MOODS.find((x) => x.id === p.mood)!;
  return [
    `Vertical phone selfie video, one continuous take, no cuts. A fictional adult clearly in their ${p.age}, with visible signs of that age${p.look ? `: ${p.look}` : ""}. An ordinary, invented person who resembles no real or famous person. They are ${place.text}, holding the phone at arm's length and looking into the lens.`,
    `Manner: ${mood.text}. They do not celebrate or act as if they have won something. Natural skin texture, slight handheld movement, the phone's own microphone sound, no music.`,
    `They say in clear American English, exactly these words and nothing else: "${p.script.replace(/\s+/g, " ").trim()}" They finish speaking before the clip ends.`,
    "Head and shoulders stay in the upper two thirds of the frame. No captions, no on-screen text, no logos, no brand names on clothing, no money, no casino, no slot machine, no phone screen or any other screen in view, no alcohol, no other people.",
  ].join("\n\n");
}

/** What a finished AI clip means for one ad. `heard` is the clip's speech written down by a separate model. */
export function checkSpoken(clip: { script: string; heard: string | null }, headline: string, hook: string, never: string | null): { problems: string[]; notes: string[] } {
  const said = clip.heard ?? clip.script, problems = checkClaims(said), notes: string[] = [];
  if (hook) problems.push(...checkClaims(hook));
  if (never) { const bad = offerWords(said); if (bad.length) problems.push(`The creator uses offer or reward wording, which ${never} ads can never have: ${bad.map((w) => `"${w}"`).join(", ")}.`); }
  else {
    const amounts = (s: string) => new Set((s.match(/\d[\d,.]*\d|\d/g) ?? []).map((n) => n.replace(/,/g, ""))), shown = amounts(headline), extra = [...amounts(said)].filter((n) => !shown.has(n));
    if (extra.length) problems.push(`The creator says ${extra.join(" and ")}, which is not in the headline.`);
  }
  if (clip.heard === null) notes.push("The words in this clip could not be written down for checking, so listen to all of it.");
  else {
    const want: string[] = words(clip.script), got: string[] = words(clip.heard), missing = want.filter((w) => !got.includes(w)), added = got.filter((w) => !want.includes(w));
    if (missing.length + added.length > Math.max(1, want.length * 0.12)) notes.push(`The creator does not quite say what was written. It sounds like: ${clip.heard}`);
  }
  notes.push(AI_REMINDER);
  return { problems: [...new Set(problems)], notes };
}
