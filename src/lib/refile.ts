// Sorts files again after the sorting rules improve. Only takes files out of "other", and never touches the files themselves.
import path from "node:path";
import type { Library } from "./library";
import { sortFile } from "./sort-kit";

export type Move = { id: string; game: string; from: string; to: string };

export async function refile(library: Library, { skip, apply = false }: { skip?: RegExp; apply?: boolean } = {}): Promise<Move[]> {
  const all = await library.rows<{ id: string; game: string; path: string }>(
    "select a.id, g.title as game, a.path from assets a join games g on g.id = a.game_id where not g.placeholder order by lower(g.title), a.path");
  const taken = new Set(all.map((a) => `${a.game}\n${a.path}`)), moves: Move[] = [];
  for (const a of all) {
    if (!a.path.startsWith("other/") || skip?.test(a.path)) continue;
    const target = sortFile(a.path.slice("other/".length));
    if (!target || !/^(recordings|logo)\//.test(target)) continue;
    const { dir, name, ext } = path.posix.parse(target);
    let to = target;
    for (let n = 2; taken.has(`${a.game}\n${to}`); n++) to = `${dir}/${name} (${n})${ext}`;
    taken.add(`${a.game}\n${to}`);
    moves.push({ id: a.id, game: a.game, from: a.path, to });
  }
  if (apply) await library.moveAssets(moves.map((m) => ({ id: m.id, path: m.to })));
  return moves;
}

export const undoRefile = (library: Library, moves: Move[]) => library.moveAssets(moves.map((m) => ({ id: m.id, path: m.from })));
