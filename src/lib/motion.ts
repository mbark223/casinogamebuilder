// What a motion clip may ask for: the models, the movements, and the rules added to every request.
// Safe to load in the browser.

export type MotionModel = {
  id: string; name: string; note: string; maker: "seedance" | "kling";
  seconds: { min: number; max: number };
  resolutions: string[];
};

/** Input rules copied from each model's schema on fal, on the day in CHECKED. The first is the default. */
export const MODELS: MotionModel[] = [
  { id: "bytedance/seedance-2.5/us/image-to-video", name: "Seedance 2.5", note: "The default. Runs in the US. Has a 480p size for cheap drafts.", maker: "seedance", seconds: { min: 4, max: 30 }, resolutions: ["480p", "720p", "1080p", "4k"] },
  { id: "bytedance/seedance-2.6/image-to-video", name: "Seedance 2.6", note: "The newest Seedance. Often refuses pictures that show people.", maker: "seedance", seconds: { min: 4, max: 30 }, resolutions: ["720p", "1080p", "4k"] },
  { id: "bytedance/seedance-2.6/flash/image-to-video", name: "Seedance 2.6 Flash", note: "Faster and cheaper than 2.6. Often refuses pictures that show people.", maker: "seedance", seconds: { min: 4, max: 30 }, resolutions: ["720p", "1080p"] },
  { id: "kling/v4.5-preview/image-to-video", name: "Kling 4.5 Preview", note: "Low price for 1080p, and clips of up to 45 seconds. 480p is a draft.", maker: "kling", seconds: { min: 3, max: 45 }, resolutions: ["480p", "1080p"] },
  { id: "kling/v4/flash/image-to-video", name: "Kling 4.0 Flash", note: "Quick drafts at 720p.", maker: "kling", seconds: { min: 3, max: 20 }, resolutions: ["720p"] },
];
export const CHECKED = "2026-12-31";

/** Picture-to-video models that fal added after MODELS was last checked. */
export function newModels(list: any): string[] {
  const found = Array.isArray(list?.models) ? list.models : [];
  return found.filter((m: any) => /\/image-to-video$/.test(m?.endpoint_id) && String(m.metadata?.date).slice(0, 10) > CHECKED).map((m: any) => String(m.metadata.display_name ?? m.endpoint_id));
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
