// npm run refile -- [--skip <pattern>] [--apply]   or   npm run refile -- --undo <data/refile-....json>
// Shows which files in "other" the current rules would count as logos or recordings. --apply moves them.
// Stop the app first: only one program can use the library at a time.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { openLibrary, type Library } from "../src/lib/library";
import { refile, undoRefile } from "../src/lib/refile";

const { values: v } = parseArgs({ options: { skip: { type: "string" }, apply: { type: "boolean" }, undo: { type: "string" } } });
const dataDir = path.resolve(process.env.DATA_DIR ?? "data");

const report = async (library: Library) => (await library.listGames()).map((g) => {
  const of = (c: string) => g.assets.filter((a) => a.category === c), symbols = of("symbols").filter((a) => a.transparent);
  return {
    title: g.title, transparentLogo: of("logo").some((a) => a.transparent), logo: of("logo").length > 0, keyArt: of("key-art").length > 0,
    background: g.assets.some((a) => a.isBackground), reelFrame: of("reel").length > 0, symbols: symbols.length,
    longestRecording: Math.max(0, ...of("recordings").map((a) => a.duration ?? 0)),
    ready: g.readiness.filter((r) => r.ready).map((r) => r.format), missing: Object.fromEntries(g.readiness.filter((r) => !r.ready).map((r) => [r.format, r.missing])),
  };
});
const count = (games: Awaited<ReturnType<typeof report>>) => {
  const n: Record<string, number> = {};
  for (const g of games) for (const f of g.ready) n[f] = (n[f] ?? 0) + 1;
  return n;
};

const library = await openLibrary(dataDir);
try {
  const before = await report(library);
  if (v.undo) {
    const { moves } = JSON.parse(await readFile(v.undo, "utf8"));
    await undoRefile(library, moves);
    console.log(`Put ${moves.length} files back.`);
  } else {
    const moves = await refile(library, { skip: v.skip ? new RegExp(v.skip, "i") : undefined, apply: v.apply });
    for (const m of moves) console.log(`${m.game}: ${m.to}`);
    console.log(`${moves.length} files ${v.apply ? "moved" : "would move. Add --apply to move them"}.`);
    if (v.apply && moves.length) {
      const file = path.join(dataDir, `refile-${Date.now()}.json`);
      await writeFile(file, JSON.stringify({ moves, before, after: await report(library) }, null, 1));
      console.log(`To undo: npm run refile -- --undo ${file}`);
    }
  }
  console.log("Games ready before", count(before), "after", count(await report(library)));
} finally { await library.close(); }
