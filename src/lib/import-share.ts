// Loads a client's file share into the library, one shared file at a time. Safe to stop and run again.
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { route, type GameMap, type MappedGame } from "./game-map";
import type { Library } from "./library";
import { sortFile } from "./sort-kit";
import { eachFile } from "./unzip";

export type ShareFile = { id: string; path: string; bytes: number; url?: string };
export type ImportReport = { loaded: number; copies: number; notArt: number; lost: string[]; unassigned: string[]; failed: { path: string; why: string }[] };
type Options = {
  files: ShareFile[]; map: GameMap; library: Library; dataDir: string;
  download: (file: ShareFile, to: string) => Promise<void>;
  log: (line: string) => void;
  /** Titles to load; everything in the map when left out. */
  only?: string[];
  parallel?: number; attempts?: number;
};
type Taken = { id: string; hashes: Map<string, string>; queue: Promise<unknown> };

async function sha256(file: string) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

export async function importShare({ files, map, library, dataDir, download, log, only, parallel = 4, attempts = 4 }: Options): Promise<ImportReport> {
  const report: ImportReport = { loaded: 0, copies: 0, notArt: 0, lost: [], unassigned: [], failed: [] };
  const temp = path.join(dataDir, "tmp", "import");
  await mkdir(temp, { recursive: true });
  const progressFile = path.join(dataDir, "import-progress.json");
  const done = new Set<string>(JSON.parse(await readFile(progressFile, "utf8").catch(() => "[]")));
  const wanted = (game?: MappedGame) => !!game && (!only || only.includes(game.title));

  const games = new Map<MappedGame, Promise<Taken>>();
  const openGame = (game: MappedGame) => {
    if (!games.has(game)) games.set(game, (async () => {
      const { id } = await library.saveGame({ provider: game.provider, title: game.title, usageRights: map.usageRights });
      return { id, hashes: await library.assetHashes(id), queue: Promise.resolve() };
    })());
    return games.get(game)!;
  };

  /** Files of one game are saved one by one, so two files can never claim the same name. */
  const save = async (game: MappedGame, target: string, file: string) => {
    const taken = await openGame(game);
    const work = taken.queue.then(async () => {
      const hash = await sha256(file);
      const { dir, name, ext } = path.posix.parse(target);
      const category = target.split("/")[0];
      for (const [p, h] of taken.hashes) {
        if (h === hash && p.split("/")[0] === category && path.posix.basename(p) === name + ext) { report.copies++; return; }
      }
      let free = target;
      for (let n = 2; taken.hashes.has(free); n++) {
        if (taken.hashes.get(free) === hash) { report.copies++; return; }
        free = `${dir}/${name} (${n})${ext}`;
      }
      await library.saveAsset(taken.id, free, createReadStream(file));
      taken.hashes.set(free, hash);
      report.loaded++;
    });
    taken.queue = work.catch(() => {});
    return work;
  };

  const target = (full: string) => {
    const r = route(map, full);
    return wanted(r?.game) ? { game: r!.game!, path: sortFile(r!.rest) } : null;
  };
  const holdsWanted = (p: string) => wanted(route(map, p)?.game) || map.games.some((g) => wanted(g) && g.from.some((f) => f.startsWith(`${p}/`)));

  const todo = files.filter((f) => {
    if (done.has(f.id)) return false;
    if (holdsWanted(f.path)) return true;
    if (!route(map, f.path) && !map.games.some((g) => g.from.some((x) => x.startsWith(`${f.path}/`)))) report.unassigned.push(f.path);
    return false;
  });

  const loadOne = async (file: ShareFile) => {
    const to = path.join(temp, randomUUID());
    try {
      for (let attempt = 1; ; attempt++) {
        try {
          await download(file, to);
          const { size } = await stat(to);
          if (size !== file.bytes) throw new Error(`The download has the wrong size (${size} of ${file.bytes} bytes).`);
          break;
        } catch (e) {
          if (attempt >= attempts) throw e;
          await new Promise((ok) => setTimeout(ok, 1000 * 2 ** attempt));
        }
      }
      await eachFile(to, file.path, temp,
        async (full, f) => { const t = target(full); if (t?.path) await save(t.game, t.path, f); else if (t) report.notArt++; },
        (full) => { report.lost.push(full); },
        (full) => {
          const t = target(full);
          if (t) { if (t.path) return true; report.notArt++; return false; }
          if (!route(map, full) && sortFile(full)) report.unassigned.push(full);
          return false;
        });
    } finally { await rm(to, { force: true }); }
  };

  let next = 0, finished = 0, writing = Promise.resolve();
  const markDone = (id: string) => (writing = writing.then(async () => {
    done.add(id);
    await writeFile(`${progressFile}.new`, JSON.stringify([...done]));
    await rename(`${progressFile}.new`, progressFile);
  }));
  await Promise.all(Array.from({ length: parallel }, async () => {
    while (next < todo.length) {
      const file = todo[next++];
      try {
        await loadOne(file);
        // A run for a few games may leave other games' files in the same zip unread.
        if (!only) await markDone(file.id);
      } catch (e) {
        report.failed.push({ path: file.path, why: e instanceof Error ? e.message : String(e) });
      }
      log(`${++finished} of ${todo.length}  ${file.path}`);
    }
  }));
  return report;
}
