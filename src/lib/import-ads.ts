// Turns files listed in a Frame.io share into ads. Pure: scripts/import-ads.mts does the browsing and downloading.
import { describeAd, type Ad } from "./ads";
import { UserError } from "./library";

export type ShareFile = {
  id: string; name: string; filetype: string; insertedAt: string;
  media?: {
    metadata?: { originalWidth?: number; originalHeight?: number } | null; duration?: number | null; original?: { filesizeInBytes?: number } | null;
    imageTranscodes?: { key: string; streamUrl: string | null }[]; videoTranscodes?: { key: string; streamUrl: string | null }[];
    thumbScrubSprite?: { frames: number; tileX: number; tileY: number; streamUrl: string } | null;
  } | null;
};
type Fix = { games?: string[]; market?: string; warning?: string; skip?: boolean };
/** What names get wrong or leave out. Private to the partner, so it is passed in and never kept in this repo. */
export type Fixes = { campaigns: Record<string, Fix>; files: (Fix & { match: RegExp })[]; games: Record<string, string[]> };
export type Found = { ad: Ad; still: { url: string; tiles?: [number, number]; tile?: number } | null; clip: string };

export function parseFixes(v: any): Fixes {
  return {
    campaigns: v?.campaigns ?? {}, games: v?.games ?? {},
    files: (v?.files ?? []).map((f: any) => {
      if (typeof f?.match !== "string") throw new UserError("Every file fix needs a match.");
      return { ...f, match: new RegExp(f.match, "i") };
    }),
  };
}

export function toAd(f: ShareFile, root: string, folders: string[], share: string, fixes: Fixes): Found | null {
  const playables = /playable/i.test(root), zip = f.filetype === "application/zip" && playables;
  if (!zip && !/^(image\/(png|jpeg|webp|gif)|video\/)/.test(f.filetype)) return null;
  const p = [...folders, f.name], m = f.media ?? {};
  const matched = [fixes.campaigns[folders[0]], ...fixes.files.filter((x) => x.match.test(p.join("/")))].filter((x) => x !== undefined);
  if (matched.some((x) => x.skip)) return null;
  const about = describeAd(p, f.filetype, m.metadata?.originalWidth ?? 0, m.metadata?.originalHeight ?? 0);
  if (playables) about.format = "playable";
  if (zip) about.place = "Interactive";
  let warning = "";
  for (const x of matched) { about.games = x.games ?? about.games; about.market = x.market ?? about.market; warning = x.warning ?? warning; }
  about.games = [...new Set(about.games.flatMap((g) => fixes.games[g] ?? [g]))];
  const pick = (l: { key: string; streamUrl: string | null }[] | undefined, ...keys: string[]) => keys.map((k) => l?.find((t) => t.key === k)?.streamUrl).find(Boolean) ?? "";
  const s = m.thumbScrubSprite, picture = pick(m.imageTranscodes, "image_full", "image_high", "image_small"), clip = pick(m.videoTranscodes, "video_h264_180");
  const still = picture ? { url: picture } : s?.streamUrl ? { url: s.streamUrl, tiles: [s.tileX, s.tileY] as [number, number], tile: s.frames - 1 } : null;
  return {
    still, clip,
    ad: { id: f.id, name: f.name, campaign: folders[0], made: f.insertedAt.slice(0, 10), ...about, seconds: Math.round(m.duration ?? 0), still: still ? `${f.id}.webp` : "", clip: clip ? `${f.id}.mp4` : "", link: `${share}view/${f.id}`, warning },
  };
}

/** Where one frame sits in a sheet of them. Frame.io leaves a line one pixel wide between frames. */
export function frame(width: number, height: number, [across, down]: [number, number], n: number) {
  const gap = (width + 1) % across === 0 && (height + 1) % down === 0 ? 1 : 0;
  const w = Math.floor((width + gap) / across) - gap, h = Math.floor((height + gap) / down) - gap;
  return { left: (n % across) * (w + gap), top: Math.floor(n / across) * (h + gap), width: w, height: h };
}
