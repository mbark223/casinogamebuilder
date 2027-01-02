import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ffmpeg } from "@/lib/ffmpeg";
import { openLibrary, type Library } from "@/lib/library";
import { bestStart, momentIn, readSteps, type Step } from "@/lib/moment";

let dir: string, file: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "moment-")); file = path.join(dir, "v.mp4");
  // Five seconds of title card, twelve of a game whose reels move inside a still frame, and four of an end card.
  const noise = (seed: number, y = "Y") => `nullsrc=s=40x40:r=16:d=12,geq=lum='mod(X*${seed}+${y}*${y}*37+X*${y}*11,256)':cb=128:cr=128`;
  execFileSync(ffmpeg(), ["-v", "error", "-f", "lavfi", "-i", "color=c=0x882222:s=320x320:r=16:d=5", "-f", "lavfi", "-i", `${noise(53)},scale=320:320:flags=neighbor`, "-f", "lavfi", "-i", `${noise(91, "(Y+N)")},scale=160:160:flags=neighbor`, "-f", "lavfi", "-i", "color=c=0x222288:s=320x320:r=16:d=4",
    "-filter_complex", "[1][2]overlay=80:80:shortest=1,format=yuv420p,setsar=1[g];[0]format=yuv420p,setsar=1[a];[3]format=yuv420p,setsar=1[b];[a][g][b]concat=n=3:v=1:a=0", "-c:v", "libx264", "-preset", "ultrafast", file]);
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("the best moment of a recording", () => {
  it("skips the title card and the end card", async () => {
    const steps = await readSteps(file);
    for (const length of [5, 8.8, 11]) {
      const start = bestStart(steps, length, 21);
      expect(start).toBeGreaterThanOrEqual(5); expect(start + length).toBeLessThanOrEqual(17.5);
    }
  });
  it("is not fooled by a trailer that closes on the card it opened with", () => {
    // A detailed card at both ends, and two game screens in between that each show only for a few seconds.
    const screen = (seed: number) => Float32Array.from({ length: 256 }, (_, i) => (i * i * seed + i * 31) % 256);
    const run = (seed: number, n: number, moves: number): Step[] => Array.from({ length: n }, () => ({ still: 0.6, moves, detail: 20, jump: 3, look: screen(seed) }));
    const steps = [...run(7, 6, 0.3), ...run(11, 9, 0.1), ...run(13, 9, 0.1), ...run(11, 9, 0.1), ...run(7, 6, 0.3)];
    const start = bestStart(steps, 3);
    expect(start).toBeGreaterThanOrEqual(3); expect(start + 3).toBeLessThanOrEqual(16.5);
  });
  it("never starts too late for the ad to fit, and copes with a recording as long as the ad", async () => {
    const steps = await readSteps(file);
    expect(bestStart(steps, 21, 21)).toBe(0);
    expect(bestStart(steps, 20, 21)).toBeLessThanOrEqual(1);
  });
  it("says so when there is no video to look at", async () => { await expect(readSteps(path.join(dir, "none.mp4"))).rejects.toThrow(/could not be looked at/); });
  it("keeps its picks, and refuses files that are not recordings", async () => {
    const lib: Library = await openLibrary(path.join(dir, "data"));
    try {
      const asset = { id: "6b4bdc08-a089-4849-b957-2232f8e93358", category: "recordings", kind: "video", problem: null, duration: 21 };
      let reads = 0;
      const fake = { readAsset: async (id: string) => (id === asset.id ? { asset, local: async () => { reads++; return file; } } : null), rows: async (sql: string, args: unknown[]) => { if (/^insert/.test(sql)) { kept.push(args); return []; } return kept.filter((k) => k[0] === args[0] && k[1] === args[1]).map((k) => ({ start: k[2] })); } } as unknown as Library, kept: unknown[][] = [];
      const first = await momentIn(fake, asset.id, 8.8);
      expect(await momentIn(fake, asset.id, 8.8)).toBe(first);
      await momentIn(fake, asset.id, 5);
      expect(reads).toBe(1); expect(kept).toHaveLength(2);
      await expect(momentIn(fake, asset.id, 30)).rejects.toThrow(/too short/);
      await expect(momentIn(fake, "other", 5)).rejects.toThrow(/gameplay recording/);
      expect(await lib.rows("select * from best_moments")).toEqual([]);
    } finally { await lib.close(); }
  });
});
