// Provider kits each have their own folders. This files them under ours, going by the names providers use.
import type { Category } from "./plan";

const NOT_MARKETING = /^(__macosx|certificates?|help files.*|ital(ian|y) (game )?projects?( files)?)$/i;
/** "MainGame_Image2" reads as "main game image2", so whole words can be matched. */
const words = (s: string) => s.replace(/\.zip$/i, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();

const IMAGE = /\.(png|jpe?g|webp|gif|avif|svg|tiff?|psd|psb|ai|eps)$/i;
const VIDEO = /\.(mp4|m4v|mov|webm|mkv|avi)$/i;
const AUDIO = /\.(wav|mp3|ogg|m4a|aac|flac)$/i;

// Finished ads, screenshots, and the pieces animations and menus are made of.
const NOT_ART_FOLDER = /\b(screens?|screenshots?|tiles?|banners?|thumbnails?|thumbs?|promo|animat\w*|spine|sequence|working files?|user ?interface|ui|textures?|fonts?|menu|win ?celebrations|reel ?fx|paylines|bonus ?pick|rgp|social|ads?|launch icon|i ?os|press material|spin gifts|svgs?|static jpg|flames?|(left|right) ?fire)\b|flame$/;
const NOT_ART_FILE = /\b(screenshots?|tiles?|banners?|thumbnails?|thumb|icon|button|animated|promo|sheen|glow|shine|gradient|texture|ml|cz)\b|\bthumb\d/;
const PROMO_VIDEO = /trailer|teaser|marketing ?vid|\b(promo|promos|sizzle|tv ?spot|thumbnails?|tiles?|coming ?soon|countries|spotlight|banner|animated?|animations?|social|winner|outro|intro|rgp|epic marketing pack|bet ?mgm|fan ?duel|draft ?kings|caesars?|penn|hard ?rock)\b/;
const GAMEPLAY = /\b(game ?play|game ?pay|game ?focus|screen recording)|demo\b/;
/** Cut for another casino, or squeezed into a thin web banner. */
const NOT_OURS = /\b(bet ?mgm|fan ?duel|draft ?kings|caesars?|penn|hard ?rock|1200 ?x ?300)\b/;

function folderCategory(folder: string): Category | null {
  if (/\b(symbols?|syms?)\b/.test(folder)) return "symbols";
  if (/\blogos?\b/.test(folder)) return "logo";
  if (/^(reels?|reel (frames?|layout|backgrounds?))$/.test(folder)) return "reel";
  if (/\b(bg|bkg|backgrounds?)\d*$|\bcharacters?\b|\b(game|key) ?art\b|\bmain ?game ?image\b|\bdisplay images?\b|\bbox image\b/.test(folder)) return "key-art";
  return null;
}

function fileCategory(file: string): Category | null {
  if (/\b(bg|bkg|backgrounds?|backdrop)\d*\b/.test(file)) return "key-art";
  if (/logo/.test(file)) return "logo";
  if (/\bsym ?\d*\b|\bsymbols?\b/.test(file)) return "symbols";
  if (/\bcharacters?\b|\b(game|key) ?art\b/.test(file)) return "key-art";
  if (/\bextra reels?\b|^(reels?|frame|reel ?(frame|back|background|bg)|frame ?(base|main|bg))( (landscape|portrait|desktop|mobile))?\d*$/.test(file)) return "reel";
  return null;
}

function categoryOf(folders: string[], file: string): Category {
  const names = folders.map(words);
  const name = words(file.replace(/\.[^.]+$/, ""));
  if (AUDIO.test(file)) return "audio";
  if (VIDEO.test(file)) {
    // Promo folders can hold real play, and the file name is the best sign of it.
    if (GAMEPLAY.test(name)) return NOT_OURS.test(name) ? "other" : "recordings";
    return [name, ...names].some((n) => PROMO_VIDEO.test(n)) ? "other" : "recordings";
  }
  if (!IMAGE.test(file)) return "other";
  // A folder of logos and banners is common: only its logos count, and only the ones in English.
  if (names.some((n) => /\blogos? and (banners|thumbnails)\b/.test(n))) {
    const own = name.replace(/^logos? and (banners|thumbnails)\b/, "");
    const clear = /logo/.test(own) || (/\btransparent\b/.test(own) && /\.(png|webp)$/i.test(file));
    return clear && !/\b(cn|jp|kr|chinese|japanese|korean|thumb\w*|icon|animated|psds?)\b/.test(`${names.at(-1)} ${own}`.replace(/\blogos? and (banners|thumbnails)\b/, "")) ? "logo" : "other";
  }
  if (names.some((n) => NOT_ART_FOLDER.test(n))) return "other";
  if (NOT_ART_FILE.test(name)) return "other";

  const nearest = names.map(folderCategory).findLast((c) => c !== null);
  if (nearest === "symbols" && /^character\b/.test(name)) return "key-art";
  // Game art folders hold a bit of everything, so a clear file name wins there.
  if (nearest === "key-art") {
    const named = fileCategory(name);
    if (named === "symbols" || named === "reel") return named;
  }
  return nearest ?? fileCategory(name) ?? "other";
}

/** Returns where a file goes in the kit, or null for files that are not marketing material. */
export function sortFile(path: string): string | null {
  const parts = path.split("/").map((p) => p.replace(/[\\\u0000-\u001f]/g, "_").trim()).filter((p) => p && p !== "." && p !== "..");
  const file = parts.pop();
  if (!file || file.startsWith(".") || /^(thumbs\.db|desktop\.ini|icon\r?)$/i.test(file) || parts.some((p) => NOT_MARKETING.test(p.replace(/_/g, " ")) || p === "__MACOSX")) return null;
  const folders = parts.filter((p) => !/\.zip$/i.test(p));
  return [categoryOf(parts, file), ...folders, file].join("/");
}
