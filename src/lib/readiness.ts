// Which ad formats a kit can support, and what is missing when it can't.
import type { Category } from "./plan";

export const FORMATS = ["static", "dynamic", "video", "ugc", "playable"] as const;
export type Format = (typeof FORMATS)[number];
export const FORMAT_NAMES: Record<Format, string> = { static: "Static", dynamic: "Dynamic", video: "Video", ugc: "UGC", playable: "Playable" };

/** Proposed thresholds. Tune these against real kits. */
export const RULES = {
  staticSymbols: 3,
  playableSymbols: 8,
  recordingSeconds: 10,
  // Large enough to crop to 1080 × 1080 and 1200 × 628 without scaling up.
  dynamicKeyArt: { width: 1200, height: 1080 },
};

export type ReadinessAsset = {
  path: string;
  category: Category;
  kind: "image" | "video" | "audio" | "other";
  width: number | null;
  height: number | null;
  transparent: boolean | null;
  duration: number | null;
  isBackground: boolean;
};
export type Readiness = { format: Format; ready: boolean; missing: string[] };

/** "symbols/wild@2x.png" and "symbols/small/wild.webp" are the same symbol. */
const stem = (path: string) => path.toLowerCase().replace(/^.*\//, "").replace(/\.[^./]+$/, "").replace(/@\d+x$/, "");

export function readiness(assets: ReadinessAsset[]): Readiness[] {
  const images = (c: Category) => assets.filter((a) => a.category === c && a.kind === "image");
  const logos = images("logo");
  const art = images("key-art");
  const symbolImages = images("symbols");
  const symbolCount = new Set(symbolImages.filter((a) => a.transparent).map((a) => stem(a.path))).size;
  const solidSymbols = symbolImages.some((a) => !a.transparent);
  const recordings = assets.filter((a) => a.category === "recordings" && a.kind === "video");

  const logo = logos.some((a) => a.transparent) ? [] : [logos.length ? "a transparent logo (the one in the kit has a solid background)" : "a logo"];
  const symbols = (need: number) => {
    const short = need - symbolCount;
    if (short <= 0) return [];
    const note = solidSymbols ? ", not counting ones with a solid background" : "";
    return [`${short} more reel symbol${short === 1 ? "" : "s"} (has ${symbolCount} of ${need}${note})`];
  };
  const staticNeeds = [...logo, ...(art.length ? [] : ["key art or a background"]), ...symbols(RULES.staticSymbols)];

  const { width, height } = RULES.dynamicKeyArt;
  const largest = art.reduce<ReadinessAsset | null>((best, a) => (!best || a.width! * a.height! > best.width! * best.height! ? a : best), null);
  const cropArt = art.some((a) => a.width! >= width && a.height! >= height) ? []
    : [`key art of at least ${width} × ${height} px${largest ? ` (largest is ${largest.width} × ${largest.height})` : ""}`];

  const lengths = recordings.flatMap((a) => (a.duration === null ? [] : [a.duration]));
  const longest = Math.max(0, ...lengths);
  const recording = !recordings.length ? [`a gameplay recording of ${RULES.recordingSeconds} seconds or more`]
    : !lengths.length ? ["a recording whose length can be read"]
    : longest < RULES.recordingSeconds ? [`a recording of ${RULES.recordingSeconds} seconds or more (longest is ${Math.floor(longest * 10) / 10})`] : [];

  const missing: Record<Format, string[]> = {
    static: staticNeeds,
    dynamic: [...logo, ...cropArt],
    // The game plays on a phone in front of the key art, or of a blurred frame of the recording if there is none.
    video: [...logo, ...recording],
    ugc: [...logo, ...(recordings.length ? [] : ["a gameplay recording"])],
    playable: [
      ...logo,
      ...(art.some((a) => a.isBackground) ? [] : [art.length ? "a background (mark a key art file as one)" : "a background"]),
      ...(images("reel").length ? [] : ["a reel frame"]),
      ...symbols(RULES.playableSymbols),
    ],
  };
  return FORMATS.map((format) => ({ format, ready: !missing[format].length, missing: missing[format] }));
}

const inSentence = (names: string[]) => names.map((n, i) => (i && n !== "UGC" ? n.toLowerCase() : n));
export const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

export function summarize(all: Readiness[]): string {
  const ready = all.filter((r) => r.ready);
  if (!ready.length) return "Not ready for any format yet.";
  if (ready.length === all.length) return "Ready for every format.";
  const gaps = all.filter((r) => !r.ready).map((r) => `${FORMAT_NAMES[r.format]} needs ${list(r.missing)}.`);
  return [`${list(inSentence(ready.map((r) => FORMAT_NAMES[r.format])))} ready.`, ...gaps].join(" ");
}
