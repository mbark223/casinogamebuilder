// Turns the list of file paths a person picked into kits. Runs in the browser and on the server.

export const CATEGORIES = ["logo", "key-art", "symbols", "reel", "audio", "recordings", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export type PlannedFile = { source: string; path: string; category: Category };
export type PlannedKit = { root: string; provider: string; title: string; kitJson: string | null; files: PlannedFile[] };

const ALIASES: Record<string, Category> = {
  logo: "logo", logos: "logo",
  "key-art": "key-art", keyart: "key-art",
  symbol: "symbols", symbols: "symbols",
  reel: "reel", reels: "reel",
  audio: "audio", sound: "audio", sounds: "audio",
  recording: "recordings", recordings: "recordings",
  other: "other",
};

const categoryOf = (folder: string): Category | undefined =>
  Object.hasOwn(ALIASES, normal(folder)) ? ALIASES[normal(folder)] : undefined;
const normal = (s: string) => s.trim().toLowerCase().replace(/[\s_]+/g, "-");

const isSystemFile = (parts: string[]) =>
  parts.some((p) => p.startsWith(".") || p === "__MACOSX") || /^(thumbs\.db|desktop\.ini)$/i.test(parts.at(-1)!);

const nameFromFolder = (folder: string) =>
  folder.replace(/[-_]+/g, " ").trim().replace(/(^|\s)\p{Ll}/gu, (c) => c.toUpperCase());

export function slugify(name: string): string {
  return name.replace(/[™®©℠'’]/g, "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
}

export function planKits(paths: string[]): { kits: PlannedKit[]; skipped: string[] } {
  const files = paths.map((source) => ({ source, parts: source.split("/").filter(Boolean) }))
    .filter((f) => f.parts.length && !isSystemFile(f.parts));

  // A kit folder directly holds kit.json or one of the known folders.
  const roots = new Set<string>();
  for (const { parts } of files) {
    if (parts.at(-1)!.toLowerCase() === "kit.json") roots.add(parts.slice(0, -1).join("/"));
    const at = parts.slice(0, -1).findIndex(categoryOf);
    if (at >= 0) roots.add(parts.slice(0, at).join("/"));
  }

  const kits = new Map<string, PlannedKit>();
  const skipped: string[] = [];
  for (const { source, parts } of files) {
    // The shallowest match wins, so a known name nested inside a kit stays part of that kit.
    let depth = 0;
    while (depth < parts.length && !roots.has(parts.slice(0, depth).join("/"))) depth++;
    if (depth === parts.length) { skipped.push(source); continue; }

    const root = parts.slice(0, depth).join("/");
    let kit = kits.get(root);
    if (!kit) {
      kit = { root, provider: depth > 1 ? nameFromFolder(parts[depth - 2]) : "", title: depth ? nameFromFolder(parts[depth - 1]) : "", kitJson: null, files: [] };
      kits.set(root, kit);
    }
    const rest = parts.slice(depth);
    const category = rest.length > 1 ? categoryOf(rest[0]) : undefined;
    if (rest.length === 1 && rest[0].toLowerCase() === "kit.json") kit.kitJson = source;
    else if (category) kit.files.push({ source, category, path: [category, ...rest.slice(1)].join("/") });
    else skipped.push(source);
  }
  return { kits: [...kits.values()], skipped };
}

/** Accepts only `<known folder>/<file>` paths that are safe to store and to put in a zip. */
export function cleanAssetPath(path: string): { path: string; category: Category } | null {
  if (path.length > 500 || /[\\\u0000-\u001f]/.test(path)) return null;
  const parts = path.split("/");
  if (parts.length < 2 || parts.some((p) => !p || p === "." || p === "..")) return null;
  const category = CATEGORIES.find((c) => c === parts[0]);
  return category ? { path, category } : null;
}
