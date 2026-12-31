// What a motion clip may ask for: the models, the movements, and the rules added to every request.
// Safe to load in the browser.

export type MotionModel = {
  id: string; name: string; note: string;
  seconds: { min: number; max: number };
  resolutions: string[];
  /** The model adds sound unless told not to. Kit audio is laid in later, so clips are always silent. */
  audioSwitch: boolean;
};

/** Input rules copied from each model's API reference on open.higgsfield.ai, 2026-12-31. The first is the default. */
export const MODELS: MotionModel[] = [
  { id: "bytedance/seedance-2.5/image-to-video", name: "Seedance 2.5", note: "The default. Has a 480p size for cheap drafts.", seconds: { min: 4, max: 30 }, resolutions: ["480p", "720p", "1080p", "4k"], audioSwitch: true },
  { id: "bytedance/seedance-2.6/image-to-video", name: "Seedance 2.6", note: "Newer than 2.5, from December 23, 2026.", seconds: { min: 4, max: 30 }, resolutions: ["720p", "1080p", "4k"], audioSwitch: true },
  { id: "bytedance/seedance-2.6/flash/image-to-video", name: "Seedance 2.6 Flash", note: "Faster and cheaper. Use it to try ideas.", seconds: { min: 4, max: 30 }, resolutions: ["720p", "1080p"], audioSwitch: true },
  { id: "kling-video/v4.5-preview/image-to-video", name: "Kling 4.5 Preview", note: "Low price for long clips, up to 45 seconds.", seconds: { min: 3, max: 45 }, resolutions: ["1080p"], audioSwitch: false },
  { id: "kling-video/v4.0-flash/image-to-video", name: "Kling 4.0 Flash", note: "Quick drafts at 720p.", seconds: { min: 3, max: 20 }, resolutions: ["720p"], audioSwitch: false },
];

/** Video model families on Higgsfield's site when MODELS was last checked. Anything else there is newer. */
export const SEEN = [
  "sand/magi-2", "bytedance/seedance-2.6", "bytedance/seedance-2.6/flash", "bytedance/seedance-2.5", "bytedance/seedance-2.0",
  "meta/muse-video-2.0", "alibaba/happy-wan", "alibaba/happy-wan-prime", "alibaba/wan-3.0", "alibaba/wan-3.0-prime", "alibaba/happy-horse", "alibaba/happy-horse/v1.1",
  "kling-video/v4.5-preview", "kling-video/v4.0", "kling-video/v4.0-flash", "kling-video/v3.0/std", "kling-video/v2.6/pro", "kling-video/v2.5-turbo/standard",
  "minimax/h3-highspeed", "minimax/h3-lite", "minimax/hailuo-2.3/standard", "lightricks/ltx-2.5", "xai/grok-imagine-video/v1.5", "wan/v2.7", "wan/v2.6", "pixverse/v7",
];

/** Video families in Higgsfield's sitemap that this app has not been checked against. */
export function newFamilies(sitemap: string): string[] {
  const slugs = [...sitemap.matchAll(/<loc>[^<]*\/models\/([^<]+)\/playground<\/loc>/g)].map((m) => m[1]);
  const families = slugs.flatMap((s) => { const m = /^(.+?)\/(?:text|image|reference)-to-video(?:\/|$)/.exec(s); return m ? [m[1]] : []; });
  return [...new Set(families)].filter((f) => !SEEN.includes(f));
}

export const SHAPES = [
  { id: "9:16", name: "Vertical, 9:16", ratio: 9 / 16 },
  { id: "1:1", name: "Square, 1:1", ratio: 1 },
  { id: "16:9", name: "Wide, 16:9", ratio: 16 / 9 },
] as const;

export const MOVES = [
  { id: "alive", name: "Bring it alive", what: "The camera stays still. Light, glow and small background details move.",
    prompt: "Locked camera. Only what is already in the picture moves: light flickers and glows softly, haze and sparks drift, fabric and hair stir. Characters breathe and blink at most." },
  { id: "push", name: "Slow push in", what: "One steady move toward the main subject.",
    prompt: "One slow, steady camera push toward the main subject, no cuts, no shake. The subject stays large and sharp in frame. Soft light movement in the background." },
  { id: "depth", name: "Depth drift", what: "A small sideways move that separates foreground and background.",
    prompt: "A very small sideways camera drift that separates foreground from background in layers. No cuts, no zoom. The subject stays in the middle of the frame." },
  { id: "hook", name: "Fast opening", what: "A quick move in the first second, then calm. For the opening of a video ad.",
    prompt: "[0-1s] A quick, smooth push toward the main subject with a burst of light from the light sources already in the picture. [1s-end] The camera settles and holds still while the light calms down. No cuts." },
  { id: "loop", name: "Loop", what: "Ends on the frame it starts on, so it can repeat behind text or in a playable.",
    prompt: "Locked camera. Gentle, even movement of light and haze that rises and returns, ending exactly on the opening frame." },
] as const;
export type MoveId = (typeof MOVES)[number]["id"];

/** Provider art must stay the provider's art, and a clip must never show a win or a promise. */
export const RULES_TEXT =
  "Animate this exact picture. Keep every character, face, symbol, logo, color and the art style exactly as they are. " +
  "Do not add, remove or redesign anything. Do not add text, numbers, logos, coins, money, prizes, slot reels, buttons or people. " +
  "Do not change or animate any lettering that is already there.";

export const buildPrompt = (move: MoveId, direction: string) =>
  [MOVES.find((m) => m.id === move)!.prompt, direction.trim(), RULES_TEXT].filter(Boolean).join("\n\n");
