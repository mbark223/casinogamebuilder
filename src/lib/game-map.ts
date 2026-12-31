// Which game each file in a share belongs to. The map itself is private, so it is passed in and never kept in this repo.
export type MappedGame = { provider: string; title: string; from: string[] };
export type LeftOut = { name: string; why: string; from: string[] };
export type GameMap = { usageRights?: string; games: MappedGame[]; leaveOut: LeftOut[] };
export type Route = { rest: string; game?: MappedGame; leaveOut?: LeftOut };

/** Paths inside zips read as folders: "Week 4.zip/Fox/logo.png". The longest matching prefix wins. */
export function route(map: GameMap, path: string): Route | null {
  let best: (Route & { length: number }) | null = null;
  const consider = (from: string[], target: Omit<Route, "rest">) => {
    for (const prefix of from) {
      if (path !== prefix && !path.startsWith(`${prefix}/`)) continue;
      if (!best || prefix.length > best.length) {
        best = { ...target, length: prefix.length, rest: path === prefix ? path.split("/").at(-1)! : path.slice(prefix.length + 1) };
      }
    }
  };
  for (const game of map.games) consider(game.from, { game });
  for (const leaveOut of map.leaveOut) consider(leaveOut.from, { leaveOut });
  return best;
}
