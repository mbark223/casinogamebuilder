import { afterAll, beforeAll, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { Readable } from "node:stream";
import os from "node:os";
import path from "node:path";
import { openLibrary, type Library } from "@/lib/library";
import { refile, undoRefile } from "@/lib/refile";

let dir: string, lib: Library;
beforeAll(async () => { dir = await mkdtemp(path.join(os.tmpdir(), "refile-")); lib = await openLibrary(path.join(dir, "data")); });
afterAll(async () => { await lib.close(); await rm(dir, { recursive: true, force: true }); });

const paths = async (slug: string) => (await lib.getGame(slug))!.assets.map((a) => a.path).sort();

it("moves files that were filed under other by older rules, and can put them back", async () => {
  const g = await lib.saveGame({ provider: "Playtech", title: "Lucky Fox" });
  const before = ["logo/Logo/Fox.png", "other/Logos and Banners/PNGs/fox-transparent.png", "other/Promo Video/Fox_Gameplay.mp4", "other/Promo Video/Fox_Teaser.mp4", "other/Promo Video/Odd_Gameplay.mp4", "recordings/Promo Video/Fox_Gameplay.mp4"];
  for (const p of before) await lib.saveAsset(g.id, p, Readable.from([Buffer.from(p)]));

  const plan = await refile(lib, { skip: /Odd_/ });
  expect(plan.map((m) => [m.from, m.to])).toEqual([
    ["other/Logos and Banners/PNGs/fox-transparent.png", "logo/Logos and Banners/PNGs/fox-transparent.png"],
    ["other/Promo Video/Fox_Gameplay.mp4", "recordings/Promo Video/Fox_Gameplay (2).mp4"],
  ]);
  expect(await paths(g.slug)).toEqual(before);

  const moved = await refile(lib, { skip: /Odd_/, apply: true });
  const game = (await lib.getGame(g.slug))!;
  expect(game.assets.find((a) => a.path === moved[1].to)!.category).toBe("recordings");
  expect(await refile(lib, { skip: /Odd_/ })).toEqual([]);

  await undoRefile(lib, moved);
  expect(await paths(g.slug)).toEqual(before);
  expect((await lib.getGame(g.slug))!.assets.find((a) => a.path === moved[1].from)!.category).toBe("other");
});
